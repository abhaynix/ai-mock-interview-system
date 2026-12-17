import { Component } from "react";
import ErrorPage from "@/pages/ErrorPage";

/**
 * Catches unexpected render/runtime errors below it and shows the 500 page.
 * Pass `resetKey` (e.g. the pathname) to clear the error when it changes.
 * Set `fullScreen` when rendering above the app shell (no NavBar/Footer).
 */
export default class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error("ErrorBoundary caught an error:", error, info?.componentStack);
  }

  componentDidUpdate(prevProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  reset = () => this.setState({ error: null });

  reload = () => window.location.reload();

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    return (
      <ErrorPage
        code={offline ? "offline" : "500"}
        onRetry={this.reload}
        onHome={this.reset}
        showBack={false}
        fullScreen={this.props.fullScreen}
        details={import.meta.env.DEV ? error?.message || String(error) : undefined}
      />
    );
  }
}
