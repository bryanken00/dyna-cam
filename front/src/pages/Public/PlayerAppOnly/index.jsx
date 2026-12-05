import { Link } from "react-router";
import { Smartphone } from "lucide-react";

import { Button } from "@/components/ui/button";

import PublicLayout from "../../../components/layout/PublicLayout";
import ResultState from "../../../components/ResultState";

/**
 * BUG-036: a player-app page (Open Play, events, clubs, team invites, settings)
 * opened on the main app while VITE_PLAYER_APP_URL isn't set — say where it
 * lives instead of dropping the player on the home page.
 */
const PlayerAppOnlyPage = () => (
  <PublicLayout>
    <ResultState
      status="404"
      icon={<Smartphone className="w-6 h-6" strokeWidth={1.8} />}
      title="Open this in the DiGiSports Cam player app"
      description="This page lives in the DiGiSports Cam player app, which isn't available from this site yet. You can still book a court here."
      action={
        <Button asChild>
          <Link to="/book">Book a court</Link>
        </Button>
      }
    />
  </PublicLayout>
);

export default PlayerAppOnlyPage;
