import React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import Button from '../components/ui/Button';
import LiveCandlestickChart from '../components/LiveCandlestickChart';
import '../styles/FullScreenChart.css';

export default function CandleChartPage() {
  const { symbol } = useParams();
  const navigate = useNavigate();

  return (
    <div className="fullscreen-chart-page">
      <div className="fullscreen-header">
        <div className="header-left">
          <button 
            onClick={() => navigate(`/ticker/${symbol}`)} 
            className="back-btn-fullscreen"
            title="Back to ticker details"
          >
            ← Back
          </button>
          <h1 className="fullscreen-title">{symbol?.toUpperCase()} - Candlestick Chart</h1>
        </div>
        <button 
          onClick={() => navigate(`/ticker/${symbol}/line`)}
          className="chart-switch-btn"
          title="Switch to line chart"
        >
          📈 Line Chart
        </button>
      </div>

      <div className="fullscreen-chart-container">
        <LiveCandlestickChart symbol={symbol} fullScreen={true} />
      </div>
    </div>
  );
}
