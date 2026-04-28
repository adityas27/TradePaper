import React, { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import {
  AreaChart,
  Area,
  Brush,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import './YfHistoryLineChart.css';

const PERIOD_OPTIONS = ['1d', '5d', '1mo', '3mo', '1y'];
const MARKET_DATA_BASE_URL = import.meta.env.VITE_MARKET_DATA_API || 'http://127.0.0.1:8001';

function formatTimeLabel(value) {
  try {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      return value;
    }
    return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  } catch {
    return value;
  }
}

function formatTooltipTime(value) {
  try {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      return value;
    }
    return date.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch {
    return value;
  }
}

export default function YfHistoryLineChart({ symbol, fullScreen = false }) {
  const [period, setPeriod] = useState('1mo');
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [lastUpdate, setLastUpdate] = useState('');
  const [isFallback, setIsFallback] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  const fetchHistory = useCallback(async () => {
    if (!symbol) {
      return;
    }

    setLoading(true);
    setError('');
    setIsFallback(false);

    try {
      // Let backend decide the appropriate interval based on period
      const response = await axios.get(`${MARKET_DATA_BASE_URL}/yf-history/${symbol}`, {
        params: { period },
      });

      const apiResponse = response.data;
      console.log(`[YfHistoryLineChart] API Response for ${symbol}/${period}:`, apiResponse);

      // Handle new structured response format
      if (!apiResponse || typeof apiResponse !== 'object') {
        setError('Invalid response format from API');
        setData([]);
        return;
      }

      // Check if response has status field (new format)
      const hasNewFormat = 'status' in apiResponse;
      
      if (hasNewFormat) {
        const { status, data: responseData, message, interval_used } = apiResponse;
        
        console.log(`[YfHistoryLineChart] Status: ${status}, Message: ${message}, Interval: ${interval_used}`);

        if (!Array.isArray(responseData)) {
          setError('Invalid data format in API response');
          setData([]);
          return;
        }

        // Check for error status
        if (status === 'error') {
          setError(message || 'Failed to load data');
          setData([]);
          return;
        }

        if (responseData.length === 0) {
          setError(message || 'No data available from API');
          setData([]);
          return;
        }

        // Check if this is fallback data
        if (status === 'fallback') {
          console.warn(`[YfHistoryLineChart] Using fallback data: ${message}`);
          setIsFallback(true);
        }

        // Process the data
        const normalized = normalizeData(responseData);
        if (normalized.length === 0) {
          setError('Failed to normalize API data');
          setData([]);
          return;
        }

        setData(normalized);
        setLastUpdate(new Date().toLocaleTimeString());
        setRetryCount(0);
      } else {
        // Fallback for old response format (array)
        const rawData = Array.isArray(apiResponse) ? apiResponse : [];
        
        if (rawData.length === 0) {
          setError('No data available from API');
          setData([]);
          return;
        }

        const normalized = normalizeData(rawData);
        if (normalized.length === 0) {
          setError('Failed to normalize API data');
          setData([]);
          return;
        }

        setData(normalized);
        setLastUpdate(new Date().toLocaleTimeString());
        setRetryCount(0);
      }
    } catch (err) {
      const errorMessage = err.response?.data?.message || err.message || 'Unable to load historical chart data.';
      setError(errorMessage);
      setData([]);
      console.error(`[YfHistoryLineChart] Fetch error for ${symbol}/${period}:`, err);
    } finally {
      setLoading(false);
    }
  }, [period, symbol]);

  function normalizeData(rawData) {
    return rawData
      .map((point, idx) => {
        try {
          // Support multiple date formats
          let timestamp;
          if (typeof point.time === 'number') {
            // Already a timestamp
            timestamp = point.time;
          } else if (typeof point.time === 'string') {
            // Parse string as date
            timestamp = Date.parse(point.time);
          } else {
            return null;
          }

          const price = Number(point.price);

          // Validate data
          if (!Number.isFinite(timestamp) || !Number.isFinite(price)) {
            console.warn(`[YfHistoryLineChart] Row ${idx}: Invalid data - time=${point.time}, price=${price}`);
            return null;
          }

          return {
            time: point.time,
            timestamp,
            price,
          };
        } catch (err) {
          console.warn(`[YfHistoryLineChart] Row ${idx}: Error processing data point:`, err);
          return null;
        }
      })
      .filter((point) => point !== null)
      .sort((a, b) => a.timestamp - b.timestamp);
  }

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  const chartData = useMemo(
    () =>
      data.map((point) => ({
        ...point,
        timeLabel: formatTimeLabel(point.time),
      })),
    [data]
  );

  const minPrice = useMemo(() => {
    if (chartData.length === 0) return 0;
    return Math.min(...chartData.map((d) => d.price)) * 0.99;
  }, [chartData]);

  const maxPrice = useMemo(() => {
    if (chartData.length === 0) return 1;
    return Math.max(...chartData.map((d) => d.price)) * 1.01;
  }, [chartData]);

  const CustomTooltip = ({ active, payload }) => {
    if (active && payload && payload.length > 0) {
      const data = payload[0].payload;
      return (
        <div className="line-chart-tooltip">
          <p className="tooltip-date">{formatTooltipTime(data.time)}</p>
          <p className="tooltip-value">Price: ${(data.price || 0).toFixed(2)}</p>
        </div>
      );
    }
    return null;
  };

  const handleRetry = () => {
    setRetryCount(prev => prev + 1);
    fetchHistory();
  };

  return (
    <div className="yf-line-chart">
      <div className="yf-line-header">
        <label>
          Period
          <select 
            value={period} 
            onChange={(event) => setPeriod(event.target.value)}
            disabled={loading}
          >
            {PERIOD_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>

        <button 
          type="button" 
          className="manual-refresh" 
          onClick={handleRetry}
          disabled={loading}
        >
          {loading ? 'Refreshing...' : 'Refresh'}
        </button>

        <span className="last-update">{lastUpdate ? `Updated: ${lastUpdate}` : ''}</span>
      </div>

      {error && (
        <div className="chart-error">
          <div>{error}</div>
          {!isFallback && <small>Click "Refresh" to retry or try a different period.</small>}
        </div>
      )}

      {isFallback && (
        <div className="chart-meta chart-meta-fallback">
          <p style={{ marginTop: 0 }}>⚠️ Using fallback data</p>
          <small style={{ color: 'var(--text-secondary)', display: 'block', marginTop: '4px' }}>
            The market data service may be unavailable. Real data will load when available.
          </small>
        </div>
      )}

      {!loading && !error && chartData.length === 0 && (
        <div className="chart-meta chart-meta-info">
          <p style={{ marginTop: 0 }}>📊 No historical data available</p>
          <small style={{ color: 'var(--text-secondary)', display: 'block', marginTop: '8px' }}>
            Make sure the market data service is running on {MARKET_DATA_BASE_URL}
          </small>
        </div>
      )}

      {loading && (
        <p className="chart-meta">⏳ Loading chart data...</p>
      )}

      <div className="yf-chart-canvas">
        {chartData.length > 0 && (
          <ResponsiveContainer width="100%" height={fullScreen ? '100%' : 360}>
            <AreaChart data={chartData} margin={{ top: 8, right: 24, left: 0, bottom: 24 }}>
              <defs>
                <linearGradient id="colorPrice" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--accent-color, #1f8ef1)" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="var(--accent-color, #1f8ef1)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" />
              <XAxis
                dataKey="timeLabel"
                stroke="var(--text-secondary)"
                style={{ fontSize: '12px' }}
                tick={{ fontSize: 12 }}
                interval={Math.floor(chartData.length / 10) || 0}
              />
              <YAxis
                domain={[minPrice, maxPrice]}
                tickFormatter={(value) => `$${Number(value).toFixed(0)}`}
                width={60}
                stroke="var(--text-secondary)"
                style={{ fontSize: '12px' }}
                tick={{ fontSize: 12 }}
              />
              <Tooltip content={<CustomTooltip />} />
              <Area
                type="monotone"
                dataKey="price"
                fill="url(#colorPrice)"
                stroke="var(--accent-color, #1f8ef1)"
                strokeWidth={2.5}
                dot={false}
                activeDot={{ r: 5 }}
                isAnimationActive
              />
              {chartData.length > 12 && (
                <Brush
                  dataKey="timeLabel"
                  stroke="var(--accent-color, #1f8ef1)"
                  travellerWidth={8}
                  height={24}
                />
              )}
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}