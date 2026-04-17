from django.urls import path
from ....backend.main import views

urlpatterns = [
    # Ticker endpoints
    path('tickers/', views.ticker_list, name='ticker-list'),
    path('tickers/<str:symbol>/', views.ticker_detail, name='ticker-detail'),
    path('tickers/<str:symbol>/price/', views.ticker_price, name='ticker-price'),
    path('tickers/<str:symbol>/ohlc/', views.ticker_ohlc, name='ticker-ohlc'),

    # Watchlist endpoints
    path('watchlist/', views.watchlist_list, name='watchlist-list'),
    path('watchlist/toggle/', views.watchlist_toggle, name='watchlist-toggle'),

    # Portfolio endpoints
    path('portfolios/', views.portfolio_list, name='portfolio-list'),
    path('portfolios/<int:pk>/', views.portfolio_detail, name='portfolio-detail'),
    path('portfolios/<int:pk>/holdings/', views.portfolio_holdings, name='portfolio-holdings'),
    path('portfolios/<int:pk>/growth-history/', views.portfolio_growth_history, name='portfolio-growth-history'),

    # Stop Loss endpoints
    path('portfolios/<int:portfolio_id>/stop-loss/', views.stop_loss_list, name='stop-loss-list'),
    path('stop-loss/<int:pk>/', views.stop_loss_detail, name='stop-loss-detail'),
    path('stop-loss/<int:order_id>/logs/', views.stop_loss_logs, name='stop-loss-logs'),
    path('admin/trigger-stop-loss-check/', views.trigger_stop_loss_check, name='trigger-stop-loss-check'),

    # Transaction endpoints
    path('transactions/', views.transaction_list, name='transaction-list'),

    # Trading endpoints
    path('trade/buy/', views.trade_buy, name='trade-buy'),
    path('trade/sell/', views.trade_sell, name='trade-sell'),

    # Leaderboard endpoint
    path('leaderboard/', views.leaderboard, name='leaderboard'),
]
