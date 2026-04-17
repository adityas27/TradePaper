import React, { useState, useEffect } from 'react';
import { stopLossAPI } from '../api/trading';
import './StopLossOrders.css';

function StopLossOrders({ portfolio, onRefresh }) {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expandedOrder, setExpandedOrder] = useState(null);

  useEffect(() => {
    fetchStopLossOrders();
    // Refresh every 30 seconds
    const interval = setInterval(fetchStopLossOrders, 30000);
    return () => clearInterval(interval);
  }, [portfolio.id]);

  const fetchStopLossOrders = async () => {
    try {
      const response = await stopLossAPI.getStopLossOrders(portfolio.id);
      setOrders(response.data);
      setError('');
    } catch (err) {
      setError('Failed to fetch stop loss orders');
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleCancel = async (orderId) => {
    if (!window.confirm('Are you sure you want to cancel this stop loss order?')) {
      return;
    }

    try {
      await stopLossAPI.cancelStopLoss(orderId);
      setOrders(orders.map(order =>
        order.id === orderId ? { ...order, status: 'CANCELLED' } : order
      ));
      setError('');
    } catch (err) {
      setError('Failed to cancel order');
      console.error(err);
    }
  };

  const handleViewLogs = (orderId) => {
    setExpandedOrder(expandedOrder === orderId ? null : orderId);
  };

  const statusBadgeClass = (status) => {
    const classes = {
      'ACTIVE': 'badge-success',
      'TRIGGERED': 'badge-info',
      'CANCELLED': 'badge-danger',
      'EXPIRED': 'badge-warning',
    };
    return classes[status] || 'badge-secondary';
  };

  const getStatusIcon = (status) => {
    const icons = {
      'ACTIVE': '⏱️',
      'TRIGGERED': '✓',
      'CANCELLED': '✕',
      'EXPIRED': '⏸️',
    };
    return icons[status] || '•';
  };

  if (loading) {
    return <div className="stop-loss-loading">Loading stop loss orders...</div>;
  }

  return (
    <div className="stop-loss-container">
      <div className="stop-loss-header">
        <h2>Stop Loss Orders</h2>
        <button className="btn-refresh" onClick={fetchStopLossOrders}>
          🔄 Refresh
        </button>
      </div>

      {error && <div className="error-message">{error}</div>}

      {orders.length === 0 ? (
        <div className="no-orders">
          <p>No stop loss orders yet</p>
          <p className="text-muted">Create a stop loss order to protect your positions</p>
        </div>
      ) : (
        <div className="orders-list">
          {orders.map((order) => (
            <div key={order.id} className="order-card">
              <div className="order-main">
                <div className="order-ticker">
                  <div className="ticker-symbol">{order.ticker_symbol}</div>
                  <div className="ticker-name">{order.company_name}</div>
                </div>

                <div className="order-trigger">
                  <div className="trigger-label">Trigger</div>
                  <div className="trigger-value">
                    {order.trigger_type === 'PERCENTAGE'
                      ? `${order.trigger_value}% drop`
                      : `$${parseFloat(order.trigger_price).toFixed(2)}`}
                  </div>
                  <div className="trigger-price">
                    @ ${parseFloat(order.trigger_price).toFixed(2)}
                  </div>
                </div>

                <div className="order-quantity">
                  <div className="quantity-label">Quantity</div>
                  <div className="quantity-value">
                    {order.quantity}
                    {order.sell_all ? ' (all)' : ''}
                  </div>
                </div>

                <div className="order-status">
                  <span className={`badge ${statusBadgeClass(order.status)}`}>
                    {getStatusIcon(order.status)} {order.status}
                  </span>
                </div>

                <div className="order-actions">
                  {order.status === 'ACTIVE' && (
                    <button
                      onClick={() => handleCancel(order.id)}
                      className="btn-cancel"
                      title="Cancel this stop loss order"
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    onClick={() => handleViewLogs(order.id)}
                    className="btn-logs"
                    title="View order logs"
                  >
                    📋 Logs
                  </button>
                </div>
              </div>

              {/* Expanded Details */}
              {expandedOrder === order.id && (
                <OrderDetails order={order} />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function OrderDetails({ order }) {
  const [logs, setLogs] = useState([]);
  const [logsLoading, setLogsLoading] = useState(true);

  useEffect(() => {
    fetchLogs();
  }, [order.id]);

  const fetchLogs = async () => {
    try {
      const response = await stopLossAPI.getStopLossLogs(order.id);
      setLogs(response.data);
    } catch (err) {
      console.error('Failed to fetch logs:', err);
    } finally {
      setLogsLoading(false);
    }
  };

  return (
    <div className="order-details">
      <div className="details-section">
        <h4>Order Details</h4>
        <div className="detail-row">
          <span>Entry Price:</span>
          <strong>${parseFloat(order.position_avg_price).toFixed(2)}</strong>
        </div>
        <div className="detail-row">
          <span>Position Size:</span>
          <strong>{order.position_quantity} shares</strong>
        </div>
        <div className="detail-row">
          <span>Created:</span>
          <span>{new Date(order.created_at).toLocaleString()}</span>
        </div>
        {order.expires_at && (
          <div className="detail-row">
            <span>Expires:</span>
            <span>{new Date(order.expires_at).toLocaleString()}</span>
          </div>
        )}
        {order.triggered_at && (
          <div className="detail-row">
            <span>Triggered:</span>
            <span>{new Date(order.triggered_at).toLocaleString()}</span>
          </div>
        )}
      </div>

      {!logsLoading && logs.length > 0 && (
        <div className="details-section logs-section">
          <h4>Activity Logs</h4>
          <div className="logs-list">
            {logs.map((log, index) => (
              <div key={log.id} className="log-entry">
                <span className="log-action">{log.action}</span>
                {log.price_at_check && (
                  <span className="log-price">${parseFloat(log.price_at_check).toFixed(2)}</span>
                )}
                <span className="log-time">
                  {new Date(log.created_at).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default StopLossOrders;
