import { Component } from "react";
import * as Sentry from "@sentry/react";
import { Button } from "@/components/ui/button";
import ResultState from "./ResultState";

/**
 * A page that couldn't be downloaded (slow or dropped mobile data, or a new release
 * replaced the old files) — every route is lazy() (BUG-048).
 */
const CHUNK_ERROR =
  /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|ChunkLoadError|Loading (CSS )?chunk [\w-]+ failed/i;

const isChunkLoadError = (error) =>
  Boolean(error) && (error.name === "ChunkLoadError" || CHUNK_ERROR.test(String(error.message || "")));

const RELOADED_KEY = "dg-chunk-reload";

/**
 * Reload this same URL once for a failed page download — not again for the same URL
 * within a minute, so a page that really can't load shows Try again instead of looping.
 */
const reloadOnce = () => {
  try {
    const last = JSON.parse(sessionStorage.getItem(RELOADED_KEY) || "null");
    if (last?.href === window.location.href && Date.now() - last.at < 60 * 1000) return false;
    sessionStorage.setItem(RELOADED_KEY, JSON.stringify({ href: window.location.href, at: Date.now() }));
  } catch {
    return false; // no sessionStorage: show Try again rather than risk a loop
  }
  window.location.reload();
  return true;
};

/**
 * BUG-048: Try again reloads the page the player is on — a booking link from an email
 * stays that booking, never the home page. One around the app (main.jsx) and one per
 * route (routes/index.jsx), so moving to another page clears a route's error.
 */
class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, reloading: false };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    if (isChunkLoadError(error) && reloadOnce()) {
      this.setState({ reloading: true });
      return;
    }
    console.error("Error caught by boundary:", error, errorInfo);
    Sentry.captureException(error, { extra: errorInfo });
  }

  handleRetry = () => {
    window.location.reload();
  };

  handleHome = () => {
    window.location.assign("/");
  };

  render() {
    if (!this.state.hasError) return this.props.children;
    if (this.state.reloading) return null;
    const download = isChunkLoadError(this.state.error);
    return (
      <div
        className="min-h-screen flex items-center justify-center px-4"
        style={{ background: "var(--color-canvas)" }}
      >
        <ResultState
          status={download ? "error" : "500"}
          title={download ? "Couldn't load this page" : "Something went wrong"}
          description={
            download
              ? "Check your connection and try again."
              : "We're sorry for the inconvenience. Try again, or go back to the home page."
          }
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button onClick={this.handleRetry}>Try again</Button>
              <Button variant="outline" onClick={this.handleHome}>
                Go home
              </Button>
            </div>
          }
        />
      </div>
    );
  }
}

export default ErrorBoundary;
