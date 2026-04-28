import React, { useState, useEffect } from 'react';
import {
  AreaChart,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { getPortfolioGrowthHistory } from '../api/trading';
import './PortfolioGrowth.css';

export default function PortfolioGrowth({ holdings, prices, balance, portfolioId }) {
  const [data, setData] = useState([]);
  const [timePeriod, setTimePeriod] = useState(14);
  const [loading, setLoading] = useState(false);

  // Fetch growth history when portfolioId or timePeriod changes
  useEffect(() => {
    if (portfolioId) {
      fetchGrowthHistory();
    }
  }, [portfolioId, timePeriod]);

  const fetchGrowthHistory = async () => {
    try {
      setLoading(true);
      const response = await getPortfolioGrowthHistory(portfolioId, timePeriod);
      
      // Format dates for better display
      const formattedData = response.map(item => {
        const date = new Date(item.date);
        return {
          ...item,
          dateObj: date,
          formattedDate: date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        };
      });
      
      setData(formattedData);
    } catch (err) {
      console.error('Failed to fetch growth history:', err);
      // Fallback to current data if API fails
      const currentValue = holdings.reduce((sum, h) => {
        const currentPrice = prices[h.ticker_symbol] || parseFloat(h.avg_buy_price);
        return sum + h.quantity * currentPrice;
      }, 0);

      const investedAmount = holdings.reduce((sum, h) => {
        return sum + h.quantity * parseFloat(h.avg_buy_price);
      }, 0);

      const gain = currentValue - investedAmount;
      const today = new Date();

      setData([
        {
          date: today.toISOString().split('T')[0],
          formattedDate: today.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
          portfolio: currentValue + balance,
          investment: investedAmount,
          cash: balance,
          gain,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const CustomTooltip = ({ active, payload }) => {
    if (active && payload && payload.length > 0) {
      const data = payload[0].payload;
      return (
        <div className="growth-tooltip">
          <p className="tooltip-date">{data.formattedDate || data.date}</p>
          <p className="tooltip-row">
            <span className="label">Portfolio Value:</span>
            <span className="value">${(data.portfolio || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          </p>
          <p className="tooltip-row">
            <span className="label">Investments:</span>
            <span className="value">${(data.investment || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          </p>
          <p className="tooltip-row">
            <span className="label">Cash:</span>
            <span className="value">${(data.cash || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          </p>
          <p className={`tooltip-row gain-row ${(data.gain || 0) >= 0 ? 'positive' : 'negative'}`}>
            <span className="label">P&L:</span>
            <span className="value">{(data.gain || 0) >= 0 ? '+' : ''} ${(data.gain || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          </p>
        </div>
      );
    }
    return null;
  };
  const cash = data[data.length - 1]?.cash || 0;
  const totalPortfolioValue = data[data.length - 1]?.portfolio || 0;
  const totalGain = data[data.length - 1]?.gain || 0;
  const gainPercentage = data[data.length - 1]?.investment > 0 
    ? ((totalGain / data[data.length - 1]?.investment) * 100).toFixed(2) 
    : 0;

  return (
    <div className="portfolio-growth">
      <div className="growth-header">
        <div>
          <h3 className="chart-title">Portfolio Growth</h3>
          <p className="subtitle">Historical portfolio performance</p>
        </div>
        <div className="header-controls">
          <select 
            value={timePeriod} 
            onChange={(e) => setTimePeriod(parseInt(e.target.value))}
            className="time-period-select"
            disabled={loading}
          >
            <option value={7}>7 Days</option>
            <option value={14}>14 Days</option>
            <option value={30}>30 Days</option>
            <option value={90}>90 Days</option>
            <option value={365}>1 Year</option>
          </select>
        </div>
        <div className="growth-stats">
          <div className="stat">
            <span className="stat-label">Portfolio Value</span>
            <span className="stat-value">${totalPortfolioValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          </div>
          <div className={`stat gain ${totalGain-cash >= 0 ? 'positive' : 'negative'}`}>
            <span className="stat-label">P&L</span>
            <span className="stat-value">{totalGain >= 0} ${(totalGain-cash).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
            <span className="stat-percentage">({gainPercentage}%)</span>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="chart-loading">Loading chart...</div>
      ) : (
        <ResponsiveContainer width="100%" height={280}>
          <AreaChart data={data} margin={{ top: 8, right: 24, left: 0, bottom: 20 }}>
            <defs>
              <linearGradient id="colorPortfolio" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="var(--accent-color, #1f8ef1)" stopOpacity={0.3} />
                <stop offset="95%" stopColor="var(--accent-color, #1f8ef1)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" />
            <XAxis
              dataKey="formattedDate"
              stroke="var(--text-secondary)"
              style={{ fontSize: '12px' }}
            />
            <YAxis
              tickFormatter={(value) => `$${(value / 1000).toFixed(0)}k`}
              stroke="var(--text-secondary)"
              style={{ fontSize: '12px' }}
            />
            <Tooltip content={<CustomTooltip />} />
            <Area
              type="monotone"
              dataKey="portfolio"
              fill="url(#colorPortfolio)"
              stroke="var(--accent-color, #1f8ef1)"
              strokeWidth={2.5}
              dot={false}
              isAnimationActive
            />
          </AreaChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
