import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { TrendingDown, TrendingUp, Clock, CheckCircle, XCircle, AlertCircle } from 'lucide-react';
import Card from '../components/ui/Card';
import Button from '../components/ui/Button';
import { useTrading } from '../context/TradingContext';
import * as tradingAPI from '../api/trading';
import '../styles/StopLossMonitor.css';

export default function StopLossMonitor() {
  const navigate = useNavigate();
  const { portfolio } = useTrading();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expandedOrder, setExpandedOrder] = useState(null);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('created');

  useEffect(() => {
    if (portfolio) {
      fetchStopLossOrders();
      const interval = setInterval(fetchStopLossOrders, 30000);
      return () => clearInterval(interval);
    }
  }, [portfolio]);

  const fetchStopLossOrders = async () => {
    if (!portfolio) return;
    
    try {
      const response = await tradingAPI.getStopLossOrders(portfolio.id);
      setOrders(response);
      setError('');
    } catch (err) {
      console.error('Failed to fetch stop loss orders:', err);
      setError('Failed to load stop loss orders');
    } finally {
      setLoading(false);
    }
  };

  const handleCancel = async (orderId) => {
    if (!window.confirm('Are you sure you want to cancel this stop loss order?')) {
      return;
    }

    try {
      await tradingAPI.cancelStopLoss(orderId);
      setOrders(orders.map(o => 
        o.id === orderId ? { ...o, status: 'CANCELLED' } : o
      ));
    } catch (err) {
      setError('Failed to cancel order');
    }
  };

  const filteredOrders = statusFilter === 'ALL' 
    ? orders 
    : orders.filter(o => o.status === statusFilter);

  const sortedOrders = [...filteredOrders].sort((a, b) => {
    switch (sortBy) {
      case 'created':
        return new Date(b.created_at) - new Date(a.created_at);
      case 'status':
        return a.status.localeCompare(b.status);
      case 'profit':
        return (parseFloat(b.trigger_price) - parseFloat(b.position_avg_price)) - 
               (parseFloat(a.trigger_price) - parseFloat(a.position_avg_price));
      default:
        return 0;
    }
  });

  const stats = {
    total: orders.length,
    active: orders.filter(o => o.status === 'ACTIVE').length,
    triggered: orders.filter(o => o.status === 'TRIGGERED').length,
    expired: orders.filter(o => o.status === 'EXPIRED').length,
    cancelled: orders.filter(o => o.status === 'CANCELLED').length,
  };

  const getStatusIcon = (status) => {
    switch (status) {
      case 'ACTIVE':
        return <Clock size={16} style={{ color: '#34c759' }} />;
      case 'TRIGGERED':
        return <CheckCircle size={16} style={{ color: '#2196f3' }} />;
      case 'CANCELLED':
        return <XCircle size={16} style={{ color: '#ff3b30' }} />;
      case 'EXPIRED':
        return <AlertCircle size={16} style={{ color: '#ff9500' }} />;
      default:
        return null;
    }
  };

  const getStatusColor = (status) => {
    const colors = {
      'ACTIVE': '#34c759',
      'TRIGGERED': '#2196f3',
      'CANCELLED': '#ff3b30',
      'EXPIRED': '#ff9500',
    };
    return colors[status] || '#999';
  };

  const calculateLossMetrics = (order) => {
    const triggerPrice = parseFloat(order.trigger_price);
    const entryPrice = parseFloat(order.position_avg_price);
    const quantity = order.quantity;

    const lossPerShare = entryPrice - triggerPrice;
    const totalLoss = lossPerShare * quantity;
    const lossPercentage = ((lossPerShare / entryPrice) * 100).toFixed(2);

    return { lossPerShare, totalLoss, lossPercentage };
  };

  const isExpired = (order) => {
    if (!order.expires_at) return false;
    return new Date() > new Date(order.expires_at);
  };

  if (loading) {
    return (
      <div className="page">
        <h1 className="page-title">Stop Loss Monitor</h1>
        <Card style={{ textAlign: 'center', padding: '40px' }}>
          <p style={{ fontSize: '16px', color: '#666' }}>Loading stop loss orders...</p>
        </Card>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1 className="page-title">Stop Loss Monitor</h1>
        <Button onClick={fetchStopLossOrders}>🔄 Refresh</Button>
      </div>

      {error && (
        <div style={{
          padding: '12px 16px',
          marginBottom: '16px',
          backgroundColor: '#fff5f5',
          borderLeft: '4px solid #ff3b30',
          color: '#ff3b30',
        }}>
          {error}
        </div>
      )}

      {/* Statistics Cards */}
      <div className="stats-grid">
        <Card className="stat-card">
          <div className="stat-value">{stats.total}</div>
          <div className="stat-label">Total Orders</div>
        </Card>
        <Card className="stat-card stat-active">
          <div className="stat-value">{stats.active}</div>
          <div className="stat-label">Active</div>
        </Card>
        <Card className="stat-card stat-triggered">
          <div className="stat-value">{stats.triggered}</div>
          <div className="stat-label">Triggered</div>
        </Card>
        <Card className="stat-card stat-expired">
          <div className="stat-value">{stats.expired}</div>
          <div className="stat-label">Expired</div>
        </Card>
        <Card className="stat-card stat-cancelled">
          <div className="stat-value">{stats.cancelled}</div>
          <div className="stat-label">Cancelled</div>
        </Card>
      </div>

      {/* Filters and Sort */}
      <Card style={{ marginBottom: '16px' }}>
        <div className="monitor-controls">
          <div className="control-group">
            <label>Filter by Status:</label>
            <select 
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="control-select"
            >
              <option value="ALL">All Orders</option>
              <option value="ACTIVE">Active</option>
              <option value="TRIGGERED">Triggered</option>
              <option value="EXPIRED">Expired</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
          </div>

          <div className="control-group">
            <label>Sort by:</label>
            <select 
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="control-select"
            >
              <option value="created">Date Created (Newest)</option>
              <option value="status">Status</option>
              <option value="profit">Potential Loss</option>
            </select>
          </div>

          <div className="control-group">
            <span className="result-count">
              {sortedOrders.length} order{sortedOrders.length !== 1 ? 's' : ''}
            </span>
          </div>
        </div>
      </Card>

      {/* Orders List */}
      {sortedOrders.length === 0 ? (
        <Card style={{ textAlign: 'center', padding: '40px' }}>
          <div style={{ fontSize: '48px', marginBottom: '16px' }}>📊</div>
          <p style={{ fontSize: '16px', fontWeight: '600', marginBottom: '8px' }}>
            No {statusFilter !== 'ALL' ? statusFilter.toLowerCase() : ''} stop loss orders
          </p>
          <p style={{ fontSize: '14px', color: '#666', marginBottom: '20px' }}>
            {statusFilter === 'ALL' 
              ? 'Create a stop loss order while buying stocks to protect your positions'
              : 'Try a different filter or create a new stop loss order'
            }
          </p>
          <Button onClick={() => navigate('/market')} variant="primary">
            Go to Market
          </Button>
        </Card>
      ) : (
        <div className="orders-container">
          {sortedOrders.map((order) => {
            const metrics = calculateLossMetrics(order);
            const expired = isExpired(order);

            return (
              <Card key={order.id} className="order-monitor-card">
                {/* Card Header */}
                <div className="order-header">
                  <div className="order-info">
                    <div className="order-ticker">
                      <h3 className="ticker-symbol">{order.ticker_symbol}</h3>
                      <p className="ticker-company">{order.company_name}</p>
                    </div>
                    
                    <div className="order-status">
                      <div 
                        className="status-badge"
                        style={{ 
                          backgroundColor: `${getStatusColor(order.status)}20`,
                          color: getStatusColor(order.status),
                        }}
                      >
                        {getStatusIcon(order.status)}
                        <span>{order.status}</span>
                      </div>
                      {expired && order.status === 'ACTIVE' && (
                        <div style={{ fontSize: '12px', color: '#ff9500', fontWeight: '600' }}>
                          ⚠️ Expired
                        </div>
                      )}
                    </div>
                  </div>

                  <button
                    className="expand-btn"
                    onClick={() => setExpandedOrder(expandedOrder === order.id ? null : order.id)}
                  >
                    {expandedOrder === order.id ? '▼' : '▶'}
                  </button>
                </div>

                {/* Card Summary Row */}
                <div className="order-summary">
                  <div className="summary-item">
                    <span className="summary-label">Quantity:</span>
                    <span className="summary-value">{order.quantity} shares</span>
                  </div>
                  <div className="summary-item">
                    <span className="summary-label">Entry Price:</span>
                    <span className="summary-value">${parseFloat(order.position_avg_price).toFixed(2)}</span>
                  </div>
                  <div className="summary-item">
                    <span className="summary-label">Stop Price:</span>
                    <span className="summary-value">${parseFloat(order.trigger_price).toFixed(2)}</span>
                  </div>
                  <div className="summary-item">
                    <span className="summary-label">Max Loss:</span>
                    <span className="summary-value loss" style={{ color: '#ff3b30' }}>
                      -${Math.abs(metrics.totalLoss).toFixed(2)}
                    </span>
                  </div>
                </div>

                {/* Expanded Details */}
                {expandedOrder === order.id && (
                  <div className="order-details">
                    {/* Trigger Configuration */}
                    <div className="details-section">
                      <h4>Trigger Configuration</h4>
                      <div className="details-grid">
                        <div className="detail-item">
                          <span className="detail-label">Trigger Type:</span>
                          <span className="detail-value">
                            {order.trigger_type === 'PERCENTAGE' ? 'Percentage Drop' : 'Absolute Price'}
                          </span>
                        </div>
                        <div className="detail-item">
                          <span className="detail-label">Trigger Value:</span>
                          <span className="detail-value">
                            {order.trigger_type === 'PERCENTAGE' 
                              ? `${parseFloat(order.trigger_value).toFixed(2)}%`
                              : `$${parseFloat(order.trigger_value).toFixed(2)}`
                            }
                          </span>
                        </div>
                        {order.expires_at && (
                          <div className="detail-item">
                            <span className="detail-label">Expires At:</span>
                            <span className="detail-value">
                              {new Date(order.expires_at).toLocaleDateString()}
                              {expired && <span style={{ color: '#ff9500' }}> (Expired)</span>}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Loss Metrics */}
                    <div className="details-section">
                      <h4>Loss Metrics</h4>
                      <div className="details-grid">
                        <div className="detail-item">
                          <span className="detail-label">Loss per Share:</span>
                          <span className="detail-value loss">
                            -${metrics.lossPerShare.toFixed(2)}
                          </span>
                        </div>
                        <div className="detail-item">
                          <span className="detail-label">Total Loss:</span>
                          <span className="detail-value loss">
                            -${metrics.totalLoss.toFixed(2)}
                          </span>
                        </div>
                        <div className="detail-item">
                          <span className="detail-label">Loss Percentage:</span>
                          <span className="detail-value loss">
                            -{metrics.lossPercentage}%
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Timeline */}
                    <div className="details-section">
                      <h4>Timeline</h4>
                      <div className="timeline">
                        <div className="timeline-item">
                          <span className="timeline-label">Created:</span>
                          <span className="timeline-value">
                            {new Date(order.created_at).toLocaleString()}
                          </span>
                        </div>
                        {order.triggered_at && (
                          <div className="timeline-item">
                            <span className="timeline-label">Triggered:</span>
                            <span className="timeline-value">
                              {new Date(order.triggered_at).toLocaleString()}
                            </span>
                          </div>
                        )}
                        {order.cancelled_at && (
                          <div className="timeline-item">
                            <span className="timeline-label">Cancelled:</span>
                            <span className="timeline-value">
                              {new Date(order.cancelled_at).toLocaleString()}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Order Status Details */}
                    {order.status === 'TRIGGERED' && (
                      <div className="status-detail triggered-detail">
                        <div style={{ fontSize: '18px', marginBottom: '8px' }}>✓ Stop Loss Executed</div>
                        <p>This order was triggered and your {order.quantity} shares were automatically sold.</p>
                      </div>
                    )}

                    {order.status === 'EXPIRED' && (
                      <div className="status-detail expired-detail">
                        <div style={{ fontSize: '18px', marginBottom: '8px' }}>⏸ Order Expired</div>
                        <p>This order was not triggered before the expiration date and is no longer active.</p>
                      </div>
                    )}

                    {order.status === 'CANCELLED' && (
                      <div className="status-detail cancelled-detail">
                        <div style={{ fontSize: '18px', marginBottom: '8px' }}>✕ Order Cancelled</div>
                        <p>This order was manually cancelled by you.</p>
                      </div>
                    )}

                    {order.status === 'ACTIVE' && (
                      <div className="action-buttons">
                        <Button
                          onClick={() => navigate(`/ticker/${order.ticker_symbol}`)}
                          variant="secondary"
                        >
                          View Ticker
                        </Button>
                        <Button
                          onClick={() => handleCancel(order.id)}
                          variant="danger"
                        >
                          Cancel Order
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
