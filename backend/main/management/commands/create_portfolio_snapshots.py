from django.core.management.base import BaseCommand
from django.utils import timezone
from datetime import timedelta
from decimal import Decimal
from _MD.backend.main.models import Portfolio, PortfolioSnapshot, TradeTransaction
from main.services.market import get_live_price


class Command(BaseCommand):
    help = 'Create daily portfolio snapshots for historical tracking'

    def add_arguments(self, parser):
        parser.add_argument(
            '--portfolio-id',
            type=int,
            help='Specific portfolio ID to create snapshots for',
        )
        parser.add_argument(
            '--days',
            type=int,
            default=14,
            help='Number of days to create snapshots for (default: 14)',
        )

    def handle(self, *args, **options):
        portfolio_id = options.get('portfolio_id')
        days = options.get('days', 14)

        # Get portfolios
        if portfolio_id:
            portfolios = Portfolio.objects.filter(id=portfolio_id)
        else:
            portfolios = Portfolio.objects.all()

        if not portfolios.exists():
            self.stdout.write(
                self.style.WARNING('No portfolios found')
            )
            return

        end_date = timezone.now().date()
        start_date = end_date - timedelta(days=days - 1)

        for portfolio in portfolios:
            self.stdout.write(f'Creating snapshots for {portfolio.name}...')

            # Generate snapshot for each day
            current_date = start_date
            while current_date <= end_date:
                # Check if snapshot already exists
                snapshot_exists = PortfolioSnapshot.objects.filter(
                    portfolio=portfolio,
                    snapshot_date=current_date
                ).exists()

                if not snapshot_exists:
                    # Calculate portfolio value at this date
                    portfolio_value, investment_value, gain_loss = self.calculate_portfolio_value(
                        portfolio, current_date
                    )

                    # Create snapshot
                    PortfolioSnapshot.objects.create(
                        portfolio=portfolio,
                        snapshot_date=current_date,
                        portfolio_value=portfolio_value,
                        investment_value=investment_value,
                        cash_balance=portfolio.balance,
                        gain_loss=gain_loss,
                    )
                    self.stdout.write(
                        self.style.SUCCESS(f'  ✓ Created snapshot for {current_date}')
                    )
                else:
                    self.stdout.write(
                        self.style.WARNING(f'  - Snapshot already exists for {current_date}')
                    )

                current_date += timedelta(days=1)

            self.stdout.write(
                self.style.SUCCESS(f'✓ Completed snapshots for {portfolio.name}')
            )

    def calculate_portfolio_value(self, portfolio, as_of_date):
        """Calculate portfolio value as of a specific date based on transactions"""
        Decimal_zero = Decimal('0')
        
        # Get all transactions up to this date
        transactions = TradeTransaction.objects.filter(
            portfolio=portfolio,
            timestamp__date__lte=as_of_date
        ).order_by('timestamp')

        # Calculate positions at this date
        positions = {}
        for txn in transactions:
            symbol = txn.ticker.symbol
            if symbol not in positions:
                positions[symbol] = {
                    'quantity': 0,
                    'cost_basis': Decimal_zero,
                }

            if txn.transaction_type == 'BUY':
                positions[symbol]['quantity'] += txn.quantity
                positions[symbol]['cost_basis'] += txn.total_amount
            else:  # SELL
                positions[symbol]['quantity'] -= txn.quantity
                positions[symbol]['cost_basis'] -= txn.total_amount

        # Calculate current value using live prices
        investment_value = Decimal_zero
        portfolio_value = portfolio.balance

        for symbol, position_data in positions.items():
            if position_data['quantity'] > 0:
                investment_value += position_data['cost_basis']
                
                # For historical dates, we'd need historical prices
                # For now, use live price as approximation
                try:
                    price_data = get_live_price(symbol)
                    current_price = Decimal(str(price_data.get('price', 0)))
                except Exception:
                    # Fallback to average cost
                    current_price = position_data['cost_basis'] / position_data['quantity']

                portfolio_value += position_data['quantity'] * current_price

        gain_loss = portfolio_value - investment_value

        return portfolio_value, investment_value, gain_loss
