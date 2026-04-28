import React, { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import './LiveCandlestickChart.css';

const MARKET_DATA_BASE_URL = import.meta.env.VITE_MARKET_DATA_API || 'http://127.0.0.1:8001';

const PERIOD_OPTIONS = [
  { value: '1d', label: '📅 1 Day' },
  { value: '5d', label: '📅 5 Days' },
  { value: '1mo', label: '📅 1 Month' },
  { value: '3mo', label: '📅 3 Months' },
  { value: '1y', label: '📅 1 Year' },
];

function normalizeCandlesForChart(candles = []) {
  const byTime = new Map();

  candles.forEach((item, idx) => {
    try {
      const isoTime = item?.time;
      if (!isoTime) {
        console.warn(`Candle ${idx}: Missing time field`);
        return;
      }

      const open = Number(item?.open);
      const high = Number(item?.high);
      const low = Number(item?.low);
      const close = Number(item?.close);

      if (![open, high, low, close].every(n => Number.isFinite(n))) {
        console.warn(`Candle ${idx}: Invalid OHLC values - O:${open}, H:${high}, L:${low}, C:${close}`);
        return;
      }

      const parsed = Date.parse(isoTime);
      if (!Number.isFinite(parsed)) {
        console.warn(`Candle ${idx}: Invalid date - ${isoTime}`);
        return;
      }

      // Format date for display
      const dateObj = new Date(isoTime);
      let timeLabel;
      
      // Check if this is intraday (has time component beyond just date)
      const timeString = dateObj.toLocaleTimeString();
      if (timeString === '12:00:00 AM' || timeString === '00:00:00') {
        // Daily data - show date only
        timeLabel = dateObj.toLocaleDateString([], { month: 'short', day: 'numeric' });
      } else {
        // Intraday data - show time
        timeLabel = dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      }

      byTime.set(isoTime, {
        time: isoTime,
        timeLabel,
        open,
        high,
        low,
        close,
        isUp: close >= open,
      });
    } catch (err) {
      console.warn(`Candle ${idx}: Error processing:`, err);
    }
  });

  return [...byTime.values()].sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
}

// Custom candlestick shape renderer
function CandleStickShape(props) {
  const { x, y, width, height, payload, yAxis } = props;

  if (!payload) return null;

  const { open, high, low, close, isUp } = payload;
  
  // Fallback if yAxis is not available (Recharts limitation)
  let getY;
  
  if (yAxis && yAxis.scale) {
    const yScale = yAxis.scale;
    const yMax = yScale.domain()[1];
    const yMin = yScale.domain()[0];
    const yRange = yMax - yMin;

    getY = (price) => {
      const ratio = (price - yMin) / yRange;
      return y + height - ratio * height;
    };
  } else {
    // Fallback: estimate scale from payload range
    const dataLow = low;
    const dataHigh = high;
    const dataRange = Math.max(dataHigh - dataLow, 1);
    const dataMin = dataLow * 0.99;
    
    getY = (price) => {
      const ratio = (price - dataMin) / (dataRange * 1.02);
      return Math.max(y, Math.min(y + height, y + height - ratio * height));
    };
  }

  const highY = getY(high);
  const lowY = getY(low);
  const openY = getY(open);
  const closeY = getY(close);

  const candleColor = isUp ? '#22c55e' : '#ef4444';
  const bodyTop = Math.min(openY, closeY);
  const bodyHeight = Math.max(Math.abs(closeY - openY), 2);
  const candleWidth = Math.max(width * 0.7, 3);
  const candleX = x + (width - candleWidth) / 2;

  return (
    <g>
      {/* Wick (high-low line) */}
      <line
        x1={x + width / 2}
        y1={highY}
        x2={x + width / 2}
        y2={lowY}
        stroke={candleColor}
        strokeWidth={1.5}
      />
      {/* Body (open-close rectangle) */}
      <rect
        x={candleX}
        y={bodyTop}
        width={candleWidth}
        height={bodyHeight}
        fill={candleColor}
        stroke={candleColor}
        strokeWidth={1}
        opacity={0.9}
      />
    </g>
  );
}

export default function LiveCandlestickChart({ symbol, fullScreen = false }) {
  const [period, setPeriod] = useState('1mo');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [candles, setCandles] = useState([]);
  const [isFallback, setIsFallback] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  const fetchCandles = useCallback(async () => {
    if (!symbol) return;

    setLoading(true);
    setError('');
    setIsFallback(false);

    try {
      const response = await axios.get(`${MARKET_DATA_BASE_URL}/yf-candles/${symbol}`, {
        params: { period }
      });
      
      const apiResponse = response.data;
      console.log(`[LiveCandlestickChart] API Response for ${symbol}/${period}:`, apiResponse);

      // Check if response has status field (new format)
      const hasNewFormat = 'status' in apiResponse;
      
      if (hasNewFormat) {
        const { status, data: responseData, message, interval_used } = apiResponse;
        
        console.log(`[LiveCandlestickChart] Status: ${status}, Message: ${message}, Interval: ${interval_used}`);

        if (!Array.isArray(responseData)) {
          setError('Invalid data format in API response');
          setCandles([]);
          return;
        }

        // Check for error status
        if (status === 'error') {
          setError(message || 'Failed to load data');
          setCandles([]);
          return;
        }

        if (responseData.length === 0) {
          setError(message || 'No candle data available');
          setCandles([]);
          return;
        }

        // Check if this is fallback data
        if (status === 'fallback') {
          console.warn(`[LiveCandlestickChart] Using fallback data: ${message}`);
          setIsFallback(true);
        }

        const normalized = normalizeCandlesForChart(responseData);
        
        if (normalized.length === 0 && responseData.length > 0) {
          console.warn('No valid candles after normalization from', responseData.length, 'data points');
        }

        setCandles(normalized);
        setRetryCount(0);
      } else {
        // Fallback for old response format (array)
        const rawData = Array.isArray(apiResponse) ? apiResponse : [];
        
        if (rawData.length === 0) {
          setError('No candlestick data available');
          setCandles([]);
          return;
        }

        const normalized = normalizeCandlesForChart(rawData);
        
        if (normalized.length === 0 && rawData.length > 0) {
          console.warn('No valid candles after normalization from', rawData.length, 'data points');
        }

        setCandles(normalized);
        setRetryCount(0);
      }
    } catch (err) {
      const errorMessage = err.response?.data?.message || err.message || `Unable to load candlestick data. Is the market data service running on ${MARKET_DATA_BASE_URL}?`;
      setError(errorMessage);
      setCandles([]);
      console.error(`[LiveCandlestickChart] Candle fetch error for ${symbol}/${period}:`, err);
    } finally {
      setLoading(false);
    }
  }, [symbol, period]);

  // Fetch candles when symbol or period changes
  useEffect(() => {
    fetchCandles();
  }, [fetchCandles]);

  const minPrice = useMemo(() => {
    if (candles.length === 0) return 0;
    return Math.min(...candles.map((c) => c.low)) * 0.99;
  }, [candles]);

  const maxPrice = useMemo(() => {
    if (candles.length === 0) return 1;
    return Math.max(...candles.map((c) => c.high)) * 1.01;
  }, [candles]);

  const CustomTooltip = ({ active, payload }) => {
    if (active && payload && payload[0]) {
      const data = payload[0].payload;
      return (
        <div className="candle-tooltip">
          <p className="tooltip-time">{data.timeLabel}</p>
          <p className="tooltip-ohlc">O: ${data.open.toFixed(2)}</p>
          <p className="tooltip-ohlc">H: ${data.high.toFixed(2)}</p>
          <p className="tooltip-ohlc">L: ${data.low.toFixed(2)}</p>
          <p className="tooltip-ohlc">C: ${data.close.toFixed(2)}</p>
        </div>
      );
    }
    return null;
  };

  const handleRetry = () => {
    setRetryCount(prev => prev + 1);
    fetchCandles();
  };

  return (
    <div className="chart-wrap">
      <div className="chart-toolbar">
        <div className="header-controls">
          <select
            className="time-period-select"
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            disabled={loading}
          >
            {PERIOD_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <button 
            className="candle-retry-btn"
            onClick={handleRetry}
            disabled={loading}
            title="Refresh chart data"
          >
            {loading ? '⟳ Loading...' : '⟳ Retry'}
          </button>
        </div>
        <p className="chart-status">{loading ? '⏳ Loading...' : '✓ Ready'}</p>
      </div>

      {error && (
        <div className="chart-error">
          <div>{error}</div>
          {!isFallback && <small>Click "Retry" to try again or select a different period.</small>}
        </div>
      )}

      {isFallback && (
        <div className="chart-meta chart-meta-fallback">
          <p>⚠️ Using fallback data</p>
          <small>The market data service may be unavailable. Real data will load when available.</small>
        </div>
      )}

      {!error && !loading && candles.length === 0 && (
        <div className="chart-meta chart-meta-info">
          <p>📊 No candlestick data available</p>
          <small>Make sure the market data service is running on {MARKET_DATA_BASE_URL}</small>
        </div>
      )}

      {candles.length > 0 && (
        <ResponsiveContainer width="100%" height={fullScreen ? '100%' : 420}>
          <BarChart data={candles} margin={{ top: 20, right: 40, left: 60, bottom: 80 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.15)" />
            <XAxis
              dataKey="timeLabel"
              tick={{ fontSize: 12, fill: '#94a3b8' }}
              interval={Math.floor(candles.length / 12) || 0}
              angle={-45}
              textAnchor="end"
              height={100}
            />
            <YAxis
              domain={[minPrice, maxPrice]}
              tick={{ fontSize: 12, fill: '#94a3b8' }}
              tickFormatter={(value) => `$${value.toFixed(0)}`}
              width={60}
            />
            <Tooltip content={<CustomTooltip />} />
            <Bar 
              dataKey="close" 
              shape={<CandleStickShape />} 
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
