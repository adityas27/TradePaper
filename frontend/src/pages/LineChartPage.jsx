import React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import Button from '../components/ui/Button';
import YfHistoryLineChart from '../components/YfHistoryLineChart';
import '../styles/FullScreenChart.css';

export default function LineChartPage() {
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
          <h1 className="fullscreen-title">{symbol?.toUpperCase()} - Line Chart</h1>
        </div>
        <button 
          onClick={() => navigate(`/ticker/${symbol}/candles`)}
          className="chart-switch-btn"
          title="Switch to candlestick chart"
        >
          📊 Candlestick
        </button>
      </div>

      <div className="fullscreen-chart-container">
        <YfHistoryLineChart symbol={symbol} fullScreen={true} />
      </div>
    </div>
  );
}
