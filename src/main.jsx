import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './styles.css';

class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error) {
    console.error('ClassTrack interface error:', error);
  }
  render() {
    if (this.state.error) {
      return (
        <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, background: '#fff', color: '#1c2940', fontFamily: 'Arial, sans-serif' }}>
          <section style={{ width: 'min(100%, 560px)', padding: 28, border: '1px solid #e8edf4', borderRadius: 16, boxShadow: '0 12px 36px #263b5c12' }}>
            <h1 style={{ marginTop: 0 }}>ClassTrack could not load</h1>
            <p style={{ color: '#68758a', lineHeight: 1.6 }}>The page encountered an interface error. Refresh the page. If this continues, send the technical message below to your administrator.</p>
            <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', padding: 14, borderRadius: 8, background: '#f6f8fb', color: '#9b3e3e' }}>{this.state.error?.message || 'Unknown interface error'}</pre>
            <button onClick={() => window.location.reload()} style={{ padding: '11px 16px', border: 0, borderRadius: 8, color: '#fff', background: '#4e5cce', fontWeight: 700, cursor: 'pointer' }}>Refresh ClassTrack</button>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}

const rootElement = document.getElementById('root');
if (rootElement) {
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      <AppErrorBoundary><App /></AppErrorBoundary>
    </React.StrictMode>,
  );
}
