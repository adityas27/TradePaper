import React, { useState } from 'react';
import { stopLossAPI } from '../api/trading';
import './StopLossForm.css';

function StopLossForm({ portfolio, position, onSuccess, onCancel }) {
  const [triggerType, setTriggerType] = useState('PERCENTAGE');
  const [triggerValue, setTriggerValue] = useState('5');
  const [triggerPrice, setTriggerPrice] = useState('');
  const [quantity, setQuantity] = useState(position.quantity);
  const [sellAll, setSellAll] = useState(false);
  const [expiresAt, setExpiresAt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const entryPrice = parseFloat(position.avg_buy_price);
  const calculatedPrice = triggerType === 'PERCENTAGE'
    ? (entryPrice * (1 - parseFloat(triggerValue) / 100)).toFixed(2)
    : parseFloat(triggerPrice || 0).toFixed(2);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const data = {
        ticker: position.ticker,
        position: position.id,
        trigger_type: triggerType,
        trigger_value: parseFloat(triggerValue),
        trigger_price: triggerType === 'ABSOLUTE' ? parseFloat(triggerPrice) : null,
        quantity: sellAll ? position.quantity : parseInt(quantity),
        sell_all: sellAll,
        expires_at: expiresAt || null,
      };

      await stopLossAPI.createStopLoss(portfolio.id, data);
      onSuccess();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to create stop loss order');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="stop-loss-form-container">
      <form onSubmit={handleSubmit} className="stop-loss-form">
        <div className="form-header">
          <h3>Create Stop Loss Order</h3>
          <button
            type="button"
            className="btn-close"
            onClick={onCancel}
          >
            ×
          </button>
        </div>

        {error && <div className="error-message">{error}</div>}

        {/* Position Info */}
        <div className="position-info">
          <p><strong>{position.ticker_symbol}</strong></p>
          <p>Quantity: {position.quantity} shares @ ${entryPrice.toFixed(2)}</p>
        </div>

        {/* Trigger Type Selection */}
        <div className="form-group">
          <label>Stop Loss Type:</label>
          <div className="radio-group">
            <label>
              <input
                type="radio"
                value="PERCENTAGE"
                checked={triggerType === 'PERCENTAGE'}
                onChange={(e) => setTriggerType(e.target.value)}
              />
              Percentage Drop
            </label>
            <label>
              <input
                type="radio"
                value="ABSOLUTE"
                checked={triggerType === 'ABSOLUTE'}
                onChange={(e) => setTriggerType(e.target.value)}
              />
              Absolute Price
            </label>
          </div>
        </div>

        {/* Trigger Value Input */}
        <div className="form-group">
          <label>
            {triggerType === 'PERCENTAGE' ? 'Drop Percentage (%)' : 'Trigger Price ($)'}
          </label>
          {triggerType === 'PERCENTAGE' ? (
            <input
              type="number"
              value={triggerValue}
              onChange={(e) => setTriggerValue(e.target.value)}
              step="0.1"
              min="0.1"
              max="100"
              required
            />
          ) : (
            <input
              type="number"
              value={triggerPrice}
              onChange={(e) => setTriggerPrice(e.target.value)}
              step="0.01"
              min="0"
              required
            />
          )}
        </div>

        {/* Calculated Trigger Price */}
        <div className="form-group info-box">
          <div className="info-item">
            <span>Trigger Price:</span>
            <strong>${calculatedPrice}</strong>
          </div>
          <div className="info-item">
            <span>Current Entry Price:</span>
            <strong>${entryPrice.toFixed(2)}</strong>
          </div>
        </div>

        {/* Quantity Selection */}
        <div className="form-group">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={sellAll}
              onChange={(e) => setSellAll(e.target.checked)}
            />
            Sell Entire Position
          </label>
        </div>

        {!sellAll && (
          <div className="form-group">
            <label>Quantity to Sell:</label>
            <input
              type="number"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              min="1"
              max={position.quantity}
              required
            />
            <small>Available: {position.quantity} shares</small>
          </div>
        )}

        {/* Expiration Date */}
        <div className="form-group">
          <label>Expiration Date (Optional):</label>
          <input
            type="datetime-local"
            value={expiresAt}
            onChange={(e) => setExpiresAt(e.target.value)}
          />
        </div>

        {/* Action Buttons */}
        <div className="form-actions">
          <button type="submit" disabled={loading} className="btn-primary">
            {loading ? 'Creating...' : 'Create Stop Loss Order'}
          </button>
          <button type="button" onClick={onCancel} className="btn-secondary">
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}

export default StopLossForm;
