import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { ThemeProvider } from './context/ThemeContext';
import { LearningModeProvider } from './context/LearningModeContext';
import { TradingProvider } from './context/TradingContext';
import Layout from './components/layout/Layout';
import Dashboard from './pages/Dashboard';
import Market from './pages/Market';
import Portfolio from './pages/Portfolio';
import TradeHistory from './pages/TradeHistory';
import Watchlist from './pages/Watchlist';
import TickerDetails from './pages/TickerDetails';
import CandleChartPage from './pages/CandleChartPage';
import LineChartPage from './pages/LineChartPage';
import Leaderboard from './pages/Leaderboard';
import LearnTrading from './pages/LearnTrading';
import Settings from './pages/Settings';
import Profile from './pages/Profile';
import StopLossMonitor from './pages/StopLossMonitor';
import Login from './components/Login';
import SignUp from './components/SignUp';

function RequireAuth({ children }) {
  const location = useLocation();
  const access = typeof window !== 'undefined' ? localStorage.getItem('access') : null;

  if (!access) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return children;
}

function App() {
  return (
    <ThemeProvider>
      <LearningModeProvider>
        <TradingProvider>
        <BrowserRouter>
          <Routes>
            {/* Public auth routes */}
            <Route path="/login" element={<Login />} />
            <Route path="/signup" element={<SignUp />} />

            {/* Protected app routes */}
            <Route
              path="/"
              element={
                <RequireAuth>
                  <Layout />
                </RequireAuth>
              }
            >
              <Route index element={<Dashboard />} />
              <Route path="profile" element={<Profile />} />
              <Route path="market" element={<Market />} />
              <Route path="ticker/:symbol" element={<TickerDetails />} />
              <Route path="ticker/:symbol/candles" element={<CandleChartPage />} />
              <Route path="ticker/:symbol/line" element={<LineChartPage />} />
              <Route path="portfolio" element={<Portfolio />} />
              <Route path="trade-history" element={<TradeHistory />} />
              <Route path="watchlist" element={<Watchlist />} />
              <Route path="stop-loss-monitor" element={<StopLossMonitor />} />
              <Route path="leaderboard" element={<Leaderboard />} />
              <Route path="learn-trading" element={<LearnTrading />} />
              <Route path="settings" element={<Settings />} />
            </Route>

            {/* Fallback: redirect unknown routes to login */}
            <Route path="*" element={<Navigate to="/login" replace />} />
          </Routes>
        </BrowserRouter>
        </TradingProvider>
      </LearningModeProvider>
    </ThemeProvider>
  );
}

export default App;
