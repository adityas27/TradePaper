from django.db import models
from django.contrib.auth import get_user_model

User = get_user_model()


class Ticker(models.Model):
    symbol = models.CharField(max_length=10, unique=True)
    company_name = models.CharField(max_length=200)
    exchange = models.CharField(max_length=50, blank=True)
    sector = models.CharField(max_length=100, blank=True)
    industry = models.CharField(max_length=100, blank=True)
    parent_company = models.CharField(max_length=200, blank=True, null=True)
    description = models.TextField(blank=True)
    website = models.URLField(blank=True)
    logo_url = models.URLField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["symbol"]

    def __str__(self):
        return f"{self.symbol} - {self.company_name}"


class Portfolio(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="portfolios")
    name = models.CharField(max_length=100, default="My Portfolio")
    balance = models.DecimalField(max_digits=12, decimal_places=2, default=10000.00)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.user.username}'s {self.name}"


class Position(models.Model):
    portfolio = models.ForeignKey(Portfolio, on_delete=models.CASCADE, related_name="positions")
    ticker = models.ForeignKey(Ticker, on_delete=models.CASCADE, related_name="positions")
    quantity = models.IntegerField()
    avg_buy_price = models.DecimalField(max_digits=10, decimal_places=2)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ("portfolio", "ticker")

    def __str__(self):
        return f"{self.portfolio.name} - {self.ticker.symbol} ({self.quantity})"


class TradeTransaction(models.Model):
    TRANSACTION_TYPES = (("BUY", "Buy"), ("SELL", "Sell"))

    portfolio = models.ForeignKey(Portfolio, on_delete=models.CASCADE, related_name="transactions")
    ticker = models.ForeignKey(Ticker, on_delete=models.CASCADE, related_name="transactions")
    transaction_type = models.CharField(max_length=4, choices=TRANSACTION_TYPES)
    quantity = models.IntegerField()
    price = models.DecimalField(max_digits=10, decimal_places=2)
    total_amount = models.DecimalField(max_digits=12, decimal_places=2)
    timestamp = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-timestamp"]

    def __str__(self):
        return f"{self.transaction_type} {self.quantity} {self.ticker.symbol} @ {self.price}"

    def save(self, *args, **kwargs):
        self.total_amount = self.quantity * self.price
        super().save(*args, **kwargs)


class Watchlist(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="watchlist")
    ticker = models.ForeignKey(Ticker, on_delete=models.CASCADE, related_name="watchlisted_by")
    added_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("user", "ticker")
        ordering = ["-added_at"]

    def __str__(self):
        return f"{self.user.username} - {self.ticker.symbol}"


class StopLossOrder(models.Model):
    STATUS_CHOICES = (
        ('ACTIVE', 'Active'),
        ('TRIGGERED', 'Triggered'),
        ('CANCELLED', 'Cancelled'),
        ('EXPIRED', 'Expired'),
    )
    
    TRIGGER_TYPE_CHOICES = (
        ('PERCENTAGE', 'Percentage Drop'),
        ('ABSOLUTE', 'Absolute Price'),
    )
    
    portfolio = models.ForeignKey(Portfolio, on_delete=models.CASCADE, related_name="stop_loss_orders")
    ticker = models.ForeignKey(Ticker, on_delete=models.CASCADE, related_name="stop_loss_orders")
    position = models.ForeignKey(Position, on_delete=models.CASCADE, related_name="stop_loss_orders")
    
    # Trigger settings
    trigger_type = models.CharField(max_length=20, choices=TRIGGER_TYPE_CHOICES)
    trigger_value = models.DecimalField(null=True, blank=True, max_digits=12, decimal_places=2)
    trigger_price = models.DecimalField(null=True, blank=True, max_digits=12, decimal_places=2)
    
    # Quantity control
    quantity = models.IntegerField()
    sell_all = models.BooleanField(default=False)
    
    # Status tracking
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='ACTIVE')
    is_partial = models.BooleanField(default=False)
    
    # Timestamps
    created_at = models.DateTimeField(auto_now_add=True)
    triggered_at = models.DateTimeField(null=True, blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    expires_at = models.DateTimeField(null=True, blank=True)
    
    # Reference transaction (when triggered)
    triggered_transaction = models.ForeignKey(
        TradeTransaction, 
        null=True, 
        blank=True, 
        on_delete=models.SET_NULL,
        related_name="stop_loss_order"
    )
    
    class Meta:
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['portfolio', 'status']),
            models.Index(fields=['ticker', 'status']),
            models.Index(fields=['expires_at']),
        ]
    
    def __str__(self):
        return f"SL: {self.ticker.symbol} @ {self.trigger_price}"


class StopLossLog(models.Model):
    ACTION_CHOICES = (
        ('CREATED', 'Created'),
        ('TRIGGERED', 'Triggered'),
        ('CANCELLED', 'Cancelled'),
        ('CHECKED', 'Price Check'),
        ('FAILED', 'Execution Failed'),
    )
    
    stop_loss_order = models.ForeignKey(StopLossOrder, on_delete=models.CASCADE, related_name="logs")
    action = models.CharField(max_length=20, choices=ACTION_CHOICES)
    price_at_check = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    message = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    
    class Meta:
        ordering = ['-created_at']
    
    def __str__(self):
        return f"{self.stop_loss_order.ticker.symbol} - {self.action}"


class PortfolioSnapshot(models.Model):
    """Daily snapshot of portfolio value for historical tracking"""
    portfolio = models.ForeignKey(Portfolio, on_delete=models.CASCADE, related_name="snapshots")
    snapshot_date = models.DateField()
    portfolio_value = models.DecimalField(max_digits=12, decimal_places=2)
    investment_value = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    cash_balance = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    gain_loss = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    
    class Meta:
        ordering = ['snapshot_date']
        unique_together = ('portfolio', 'snapshot_date')
        indexes = [
            models.Index(fields=['portfolio', 'snapshot_date']),
        ]
    
    def __str__(self):
        return f"{self.portfolio.name} - {self.snapshot_date}"