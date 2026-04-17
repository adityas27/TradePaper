import React, { useState, useEffect } from 'react';
import { X } from 'lucide-react';
import './StopLossModal.css';

export default function StopLossModal({
  isOpen,
  onClose,
  onConfirm,
  symbol,
  entryPrice,
  quantity,
  loading
}) {
  const [enableStopLoss, setEnableStopLoss] = useState(false);
  const [triggerType, setTriggerType] = useState('PERCENTAGE');
  const [percentageDrop, setPercentageDrop] = useState(''); // For PERCENTAGE type only
  const [triggerPrice, setTriggerPrice] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [errors, setErrors] = useState({});

  // Calculate trigger price based on percentage drop
  useEffect(() => {
    if (triggerType === 'PERCENTAGE' && percentageDrop && entryPrice) {
      const calculated = (entryPrice * (1 - percentageDrop / 100)).toFixed(2);
      setTriggerPrice(calculated);
    }
  }, [percentageDrop, triggerType, entryPrice]);

  const validateForm = () => {
    const newErrors = {};

    if (enableStopLoss) {
      if (triggerType === 'PERCENTAGE') {
        if (!percentageDrop || percentageDrop <= 0) {
          newErrors.percentageDrop = 'Percentage must be greater than 0';
        }

        if (percentageDrop > 99) {
          newErrors.percentageDrop = 'Percentage cannot exceed 99%';
        }
      } else if (triggerType === 'ABSOLUTE') {
        if (!triggerPrice || triggerPrice <= 0) {
          newErrors.triggerPrice = 'Trigger price must be greater than 0';
        }
        if (parseFloat(triggerPrice) >= entryPrice) {
          newErrors.triggerPrice = 'Stop loss price must be less than entry price';
        }
      }

      if (expiresAt && new Date(expiresAt) <= new Date()) {
        newErrors.expiresAt = 'Expiration date must be in the future';
      }
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleConfirm = () => {
    if (!validateForm()) {
      return;
    }

    const stopLossData = enableStopLoss
      ? {
          trigger_type: triggerType,
          trigger_price: parseFloat(triggerPrice),
          expires_at: expiresAt || null,
        }
      : null;

    onConfirm(stopLossData);
  };

  if (!isOpen) return null;

  return (
    <div className="stop-loss-modal-overlay">
      <div className="stop-loss-modal">
        <div className="stop-loss-modal-header">
          <h2>Set Stop Loss for {symbol}</h2>
          <button
            className="stop-loss-close-btn"
            onClick={onClose}
            disabled={loading}
          >
            <X size={24} />
          </button>
        </div>

        <div className="stop-loss-modal-body">
          {/* Buy Summary */}
          <div className="stop-loss-summary">
            <div className="summary-item">
              <span className="summary-label">Quantity:</span>
              <span className="summary-value">{quantity} shares</span>
            </div>
            <div className="summary-item">
              <span className="summary-label">Entry Price:</span>
              <span className="summary-value">${entryPrice.toFixed(2)}</span>
            </div>
            <div className="summary-item">
              <span className="summary-label">Total Investment:</span>
              <span className="summary-value">${(quantity * entryPrice).toFixed(2)}</span>
            </div>
          </div>

          {/* Stop Loss Toggle */}
          <div className="stop-loss-toggle-section">
            <label className="stop-loss-checkbox-label">
              <input
                type="checkbox"
                checked={enableStopLoss}
                onChange={(e) => setEnableStopLoss(e.target.checked)}
                disabled={loading}
              />
              <span>Set Stop Loss Order</span>
            </label>
            <p className="stop-loss-info">
              Automatically sell if price drops below your target
            </p>
          </div>

          {/* Stop Loss Settings */}
          {enableStopLoss && (
            <div className="stop-loss-settings">
              {/* Trigger Type Selection */}
              <div className="trigger-type-group">
                <label className="trigger-type-label">Trigger Type</label>
                <div className="trigger-type-options">
                  <label className="radio-option">
                    <input
                      type="radio"
                      name="triggerType"
                      value="PERCENTAGE"
                      checked={triggerType === 'PERCENTAGE'}
                      onChange={(e) => setTriggerType(e.target.value)}
                      disabled={loading}
                    />
                    <span>Percentage Drop</span>
                  </label>
                  <label className="radio-option">
                    <input
                      type="radio"
                      name="triggerType"
                      value="ABSOLUTE"
                      checked={triggerType === 'ABSOLUTE'}
                      onChange={(e) => setTriggerType(e.target.value)}
                      disabled={loading}
                    />
                    <span>Absolute Price</span>
                  </label>
                </div>
              </div>

              {/* Percentage Drop Input */}
              {triggerType === 'PERCENTAGE' && (
                <div className="form-group">
                  <label className="form-label">Percentage Drop %</label>
                  <div className="input-wrapper">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max="99"
                      placeholder="e.g., 10"
                      value={percentageDrop}
                      onChange={(e) => setPercentageDrop(e.target.value)}
                      disabled={loading}
                      className={errors.percentageDrop ? 'error' : ''}
                    />
                    <span className="input-unit">%</span>
                  </div>
                  {errors.percentageDrop && (
                    <span className="error-message">{errors.percentageDrop}</span>
                  )}
                </div>
              )}

              {/* Display Calculated Trigger Price for Percentage */}
              {triggerType === 'PERCENTAGE' && percentageDrop && (
                <div className="form-group">
                  <label className="form-label">Stop Loss Price</label>
                  <div className="info-box">
                    <p className="info-text">
                      Stock will sell automatically when price drops to <strong>${triggerPrice}</strong>
                    </p>
                  </div>
                </div>
              )}

              {/* Absolute Trigger Price Input */}
              {triggerType === 'ABSOLUTE' && (
                <div className="form-group">
                  <label className="form-label">Trigger Price $</label>
                  <div className="input-wrapper">
                    <span className="input-prefix">$</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="e.g., 150.00"
                      value={triggerPrice}
                      onChange={(e) => setTriggerPrice(e.target.value)}
                      disabled={loading}
                      className={errors.triggerPrice ? 'error' : ''}
                    />
                  </div>
                  {errors.triggerPrice && (
                    <span className="error-message">{errors.triggerPrice}</span>
                  )}
                </div>
              )}

              {/* Loss Calculation */}
              {triggerPrice && (
                <div className="loss-calculation">
                  <div className="loss-item">
                    <span className="loss-label">Potential Loss per Share:</span>
                    <span className="loss-value">
                      -${(entryPrice - parseFloat(triggerPrice)).toFixed(2)}
                    </span>
                  </div>
                  <div className="loss-item">
                    <span className="loss-label">Total Potential Loss:</span>
                    <span className="loss-value loss-total">
                      -${(quantity * (entryPrice - parseFloat(triggerPrice))).toFixed(2)}
                    </span>
                  </div>
                  <div className="loss-item">
                    <span className="loss-label">Loss Percentage:</span>
                    <span className="loss-value">
                      -{((((entryPrice - parseFloat(triggerPrice)) / entryPrice) * 100).toFixed(2))}%
                    </span>
                  </div>
                </div>
              )}

              {/* Expiration Date */}
              <div className="form-group">
                <label className="form-label">Expiration (Optional)</label>
                <input
                  type="date"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                  disabled={loading}
                  className={errors.expiresAt ? 'error' : ''}
                  min={new Date().toISOString().split('T')[0]}
                />
                {errors.expiresAt && (
                  <span className="error-message">{errors.expiresAt}</span>
                )}
                <p className="field-hint">Order will be cancelled if not triggered by this date</p>
              </div>
            </div>
          )}
        </div>

        <div className="stop-loss-modal-footer">
          <button
            className="btn btn-secondary"
            onClick={onClose}
            disabled={loading}
          >
            Cancel
          </button>
          <button
            className="btn btn-primary"
            onClick={handleConfirm}
            disabled={loading}
          >
            {loading ? 'Processing...' : 'Confirm & Buy'}
          </button>
        </div>
      </div>
    </div>
  );
}
