from rest_framework import serializers
from .models import Ticker, Portfolio, Position, TradeTransaction, Watchlist, StopLossOrder, StopLossLog, PortfolioSnapshot


class TickerSerializer(serializers.ModelSerializer):
    class Meta:
        model = Ticker
        fields = ['id', 'symbol', 'company_name', 'exchange', 'sector', 'industry', 'parent_company', 'description', 'website', 'logo_url', 'created_at']


class PositionSerializer(serializers.ModelSerializer):
    ticker_symbol = serializers.CharField(source='ticker.symbol', read_only=True)

    class Meta:
        model = Position
        fields = ['id', 'ticker', 'ticker_symbol', 'quantity', 'avg_buy_price', 'updated_at']


class TradeTransactionSerializer(serializers.ModelSerializer):
    ticker_symbol = serializers.CharField(source='ticker.symbol', read_only=True)

    class Meta:
        model = TradeTransaction
        fields = ['id', 'portfolio', 'ticker', 'ticker_symbol', 'transaction_type', 'quantity', 'price', 'total_amount', 'timestamp']
        read_only_fields = ['total_amount', 'timestamp']


class PortfolioSerializer(serializers.ModelSerializer):
    class Meta:
        model = Portfolio
        fields = ['id', 'name', 'balance', 'created_at', 'updated_at']
        read_only_fields = ['created_at', 'updated_at']


class PortfolioDetailSerializer(serializers.ModelSerializer):
    positions = PositionSerializer(many=True, read_only=True)
    transactions = TradeTransactionSerializer(many=True, read_only=True)

    class Meta:
        model = Portfolio
        fields = ['id', 'name', 'balance', 'positions', 'transactions', 'created_at', 'updated_at']
        read_only_fields = ['created_at', 'updated_at']


class WatchlistSerializer(serializers.ModelSerializer):
    ticker_symbol = serializers.CharField(source='ticker.symbol', read_only=True)

    class Meta:
        model = Watchlist
        fields = ['id', 'ticker', 'ticker_symbol', 'added_at']
        read_only_fields = ['id', 'added_at', 'ticker_symbol']


class TickerDetailSerializer(serializers.ModelSerializer):
    in_watchlist = serializers.SerializerMethodField()
    position = serializers.SerializerMethodField()

    class Meta:
        model = Ticker
        fields = ['id', 'symbol', 'company_name', 'exchange', 'sector', 'industry', 'parent_company', 'description', 'website', 'logo_url', 'created_at', 'in_watchlist', 'position']

    def get_in_watchlist(self, obj):
        request = self.context.get('request')
        if request and request.user.is_authenticated:
            return Watchlist.objects.filter(user=request.user, ticker=obj).exists()
        return False

    def get_position(self, obj):
        request = self.context.get('request')
        if request and request.user.is_authenticated:
            portfolio = Portfolio.objects.filter(user=request.user).first()
            if portfolio:
                position = Position.objects.filter(portfolio=portfolio, ticker=obj).first()
                if position:
                    return PositionSerializer(position).data
        return None


class StopLossOrderSerializer(serializers.ModelSerializer):
    ticker_symbol = serializers.CharField(source='ticker.symbol', read_only=True)
    company_name = serializers.CharField(source='ticker.company_name', read_only=True)
    position_quantity = serializers.IntegerField(source='position.quantity', read_only=True)
    position_avg_price = serializers.DecimalField(
        source='position.avg_buy_price',
        max_digits=12,
        decimal_places=2,
        read_only=True
    )
    trigger_value = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        required=False,
        allow_null=True
    )
    trigger_price = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        required=False,
        allow_null=True
    )
    
    class Meta:
        model = StopLossOrder
        fields = [
            'id', 'portfolio', 'ticker', 'ticker_symbol', 'company_name',
            'position', 'position_quantity', 'position_avg_price',
            'trigger_type', 'trigger_value', 'trigger_price',
            'quantity', 'sell_all', 'status', 'is_partial',
            'created_at', 'triggered_at', 'cancelled_at', 'expires_at',
            'triggered_transaction'
        ]
        read_only_fields = [
            'id', 'trigger_price', 'status', 'triggered_at',
            'cancelled_at', 'triggered_transaction', 'created_at'
        ]


class StopLossLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = StopLossLog
        fields = ['id', 'stop_loss_order', 'action', 'price_at_check', 'message', 'created_at']
        read_only_fields = ['id', 'created_at']


class PortfolioSnapshotSerializer(serializers.ModelSerializer):
    class Meta:
        model = PortfolioSnapshot
        fields = ['id', 'portfolio', 'snapshot_date', 'portfolio_value', 'investment_value', 'cash_balance', 'gain_loss', 'created_at']
        read_only_fields = ['id', 'created_at']
