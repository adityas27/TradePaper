import logging
from decimal import Decimal
from datetime import timedelta
from django.utils import timezone
from django.db import transaction as db_transaction
from celery import shared_task

from .models import (
    StopLossOrder, StopLossLog, Portfolio, Position,
    TradeTransaction, Ticker
)
from ....backend.main.services.market import get_live_price

logger = logging.getLogger(__name__)

STOP_LOSS_CACHE_PREFIX = 'stop_loss_check:'


@shared_task(bind=True, max_retries=3)
def check_and_execute_stop_loss_orders(self):
    """
    Periodic task to check all active stop loss orders and execute them if triggered.
    Runs every minute via Celery Beat.
    """
    try:
        # Get all active stop loss orders
        active_orders = StopLossOrder.objects.filter(
            status='ACTIVE'
        ).select_related('ticker', 'position', 'portfolio', 'portfolio__user')
        
        logger.info(f"Checking {active_orders.count()} active stop loss orders")
        
        # Group orders by ticker for efficient API calls
        orders_by_ticker = {}
        for order in active_orders:
            if order.ticker.symbol not in orders_by_ticker:
                orders_by_ticker[order.ticker.symbol] = []
            orders_by_ticker[order.ticker.symbol].append(order)
        
        # Process each ticker
        triggered_count = 0
        for symbol, orders in orders_by_ticker.items():
            try:
                # Fetch current price
                price_data = get_live_price(symbol)
                current_price = Decimal(str(price_data.get('price', 0)))
                
                if current_price == 0:
                    logger.warning(f"Could not fetch price for {symbol}")
                    continue
                
                # Check each order for this ticker
                for order in orders:
                    if should_trigger_stop_loss(order, current_price):
                        execute_stop_loss_order.delay(order.id, str(current_price))
                        triggered_count += 1
                        log_stop_loss_action(order, 'TRIGGERED', current_price)
                    else:
                        # Log price check (less frequently to avoid excessive logging)
                        pass
                
            except Exception as e:
                logger.error(f"Error processing ticker {symbol}: {str(e)}")
                continue
        
        logger.info(f"Triggered {triggered_count} stop loss orders")
        return {
            'checked': active_orders.count(),
            'triggered': triggered_count
        }
        
    except Exception as exc:
        logger.error(f"Error in check_and_execute_stop_loss_orders: {str(exc)}")
        # Retry with exponential backoff
        raise self.retry(exc=exc, countdown=min(2 ** self.request.retries, 300))


@shared_task(bind=True, max_retries=5)
def execute_stop_loss_order(self, order_id, current_price):
    """
    Execute a specific stop loss order by creating a sell transaction.
    Triggered when stop loss condition is met.
    """
    try:
        current_price = Decimal(current_price)
        
        with db_transaction.atomic():
            # Lock the order for update
            order = StopLossOrder.objects.select_for_update().get(id=order_id)
            
            # Double-check status
            if order.status != 'ACTIVE':
                logger.warning(f"Order {order_id} is not active, skipping execution")
                return
            
            position = order.position
            portfolio = order.portfolio
            
            # Validate position still exists and has quantity
            if position.quantity < order.quantity:
                logger.warning(
                    f"Position {position.id} quantity ({position.quantity}) "
                    f"less than order quantity ({order.quantity})"
                )
                order.status = 'CANCELLED'
                order.save()
                return
            
            # Create sell transaction
            sell_price = current_price
            sell_quantity = order.quantity if not order.sell_all else position.quantity
            total_amount = sell_price * sell_quantity
            
            transaction = TradeTransaction.objects.create(
                portfolio=portfolio,
                ticker=order.ticker,
                transaction_type='SELL',
                quantity=sell_quantity,
                price=sell_price,
                total_amount=total_amount
            )
            
            # Update position
            position.quantity -= sell_quantity
            if position.quantity == 0:
                position.delete()
            else:
                position.save()
            
            # Update portfolio balance
            portfolio.balance += total_amount
            portfolio.save()
            
            # Update stop loss order
            order.status = 'TRIGGERED'
            order.triggered_at = timezone.now()
            order.triggered_transaction = transaction
            order.save()
            
            # Log the action
            log_stop_loss_action(order, 'TRIGGERED', sell_price)
            
            # Send notification to user
            notify_stop_loss_triggered.delay(
                order.id,
                order.portfolio.user.id,
                order.ticker.symbol,
                str(current_price),
                str(sell_quantity)
            )
            
            logger.info(
                f"Stop loss order {order_id} executed: "
                f"Sold {sell_quantity} {order.ticker.symbol} @ {sell_price}"
            )
            
            return {
                'order_id': order_id,
                'transaction_id': transaction.id,
                'quantity_sold': sell_quantity,
                'price': str(sell_price)
            }
    
    except StopLossOrder.DoesNotExist:
        logger.error(f"Stop loss order {order_id} not found")
        return
    except Exception as exc:
        logger.error(f"Error executing stop loss order {order_id}: {str(exc)}")
        # Retry with exponential backoff
        raise self.retry(exc=exc, countdown=min(2 ** self.request.retries, 600))


@shared_task
def cleanup_expired_stop_loss_orders():
    """
    Cleanup expired stop loss orders.
    Runs periodically (every 6 hours) via Celery Beat.
    """
    try:
        cutoff_time = timezone.now()
        
        # Get expired orders
        expired_orders = StopLossOrder.objects.filter(
            status='ACTIVE',
            expires_at__lt=cutoff_time
        ).exclude(expires_at__isnull=True)
        
        count = expired_orders.count()
        
        # Mark as expired
        expired_orders.update(status='EXPIRED')
        
        logger.info(f"Expired {count} stop loss orders")
        return {'expired_count': count}
        
    except Exception as e:
        logger.error(f"Error in cleanup_expired_stop_loss_orders: {str(e)}")
        return {'error': str(e)}


@shared_task
def notify_stop_loss_triggered(order_id, user_id, ticker_symbol, price, quantity):
    """
    Send WebSocket notification to user when stop loss is triggered.
    Can be extended for email/push notifications.
    """
    try:
        from channels.layers import get_channel_layer
        from asgiref.sync import async_to_sync
        
        channel_layer = get_channel_layer()
        
        # Send notification to user's WebSocket group
        async_to_sync(channel_layer.group_send)(
            f"user_{user_id}",
            {
                "type": "stop_loss_notification",
                "order_id": order_id,
                "ticker": ticker_symbol,
                "price": price,
                "quantity": quantity,
                "message": f"Stop loss triggered for {ticker_symbol}: Sold {quantity} shares @ ${price}"
            }
        )
        
        logger.info(f"Sent stop loss notification for order {order_id}")
        return {'notified': True}
        
    except Exception as e:
        logger.error(f"Error sending notification for order {order_id}: {str(e)}")
        return {'error': str(e)}


def should_trigger_stop_loss(order: StopLossOrder, current_price: Decimal) -> bool:
    """
    Determine if a stop loss order should be triggered based on current price.
    """
    if order.status != 'ACTIVE':
        return False
    
    # Check expiration
    if order.expires_at and timezone.now() > order.expires_at:
        return False
    
    # Check trigger condition
    if order.trigger_type == 'PERCENTAGE':
        # Percentage drop from entry price
        trigger_price = order.position.avg_buy_price * (
            1 - (Decimal(str(order.trigger_value)) / 100)
        )
    else:  # ABSOLUTE
        trigger_price = order.trigger_price
    
    return current_price <= trigger_price


def log_stop_loss_action(order: StopLossOrder, action: str, price: Decimal = None):
    """
    Log stop loss actions for audit trail.
    """
    try:
        StopLossLog.objects.create(
            stop_loss_order=order,
            action=action,
            price_at_check=price
        )
    except Exception as e:
        logger.error(f"Error logging stop loss action: {str(e)}")
