import { BrowserRouter, Routes, Route, Navigate } from "react-router";
import { Suspense, lazy } from "react";
import { ComponentLoader } from "../components/LoadingFallback";
import AdminRoute from "./pageRoutes/AdminRoute";
import BackofficeRoute from "./pageRoutes/BackofficeRoute";

const LandingPage = lazy(() => import("../pages/LandingPage"));
// Developer page: every shared component in both themes. Not linked from the product.
const ComponentGallery = lazy(() => import("../pages/ComponentGallery"));
// Player pages (PLAN-001) — no login; the QR code / share link is the credential.
// CR-053 (standalone): /court/:qrToken is the Start a game page again (CR-027).
const PublicCourt = lazy(() => import("../pages/Public/Court"));
const PublicClip = lazy(() => import("../pages/Public/Clip"));
const PublicSession = lazy(() => import("../pages/Public/Session"));
// A player streams their session to their own Facebook / YouTube (PLAN-002
// Phase G) — the setup code from the session device's QR is the credential.
const PublicStream = lazy(() => import("../pages/Public/Stream"));
// CR-053 (standalone): no booking, payment, player sign-in, My games or TV board
// in this edition — those addresses fall through to the home page.

const RootRoutes = () => {
  return (
    <BrowserRouter>
      <Routes>
        <Route
          path="/"
          element={
            <Suspense fallback={<ComponentLoader />}>
              <LandingPage />
            </Suspense>
          }
        />
        <Route
          path="/components"
          element={
            <Suspense fallback={<ComponentLoader />}>
              <ComponentGallery />
            </Suspense>
          }
        />
        <Route
          path="/court/:qrToken"
          element={
            <Suspense fallback={<ComponentLoader />}>
              <PublicCourt />
            </Suspense>
          }
        />
        <Route
          path="/clip/:shareToken"
          element={
            <Suspense fallback={<ComponentLoader />}>
              <PublicClip />
            </Suspense>
          }
        />
        <Route
          path="/session/:shareToken"
          element={
            <Suspense fallback={<ComponentLoader />}>
              <PublicSession />
            </Suspense>
          }
        />
        <Route
          path="/stream/:code"
          element={
            <Suspense fallback={<ComponentLoader />}>
              <PublicStream />
            </Suspense>
          }
        />
        <Route path="/admin/*" element={<AdminRoute />} />
        {/* PLAN-008 phase B: DGSports' back office — onboard and manage companies */}
        <Route path="/backoffice/*" element={<BackofficeRoute />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
};

export default RootRoutes;
