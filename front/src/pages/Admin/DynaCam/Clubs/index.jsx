import { Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { useClubsHooks } from "./hooks";
import ClubFormDrawer from "./components/ClubFormDrawer";
import ClubMembersSheet from "./components/ClubMembersSheet";
import DataTable from "../../../../components/DataTable";
import FilterField from "../../../../components/FilterField";
import PageHeader from "../../../../components/PageHeader";
import PaginationFooter from "../../../../components/PaginationFooter";
import RefreshButton from "../../../../components/RefreshButton";
import QueryErrorAlert from "../../../../components/QueryErrorAlert";
import SearchInput from "../../../../components/SearchInput";
import { decodeHTML } from "../../../../utils/decode-html";

const ALL = "all";

/** PLAN-009 phase F — DGSports → Clubs: a venue's clubs players join from the player app. */
const ClubsPage = () => {
  const {
    canWrite,
    search,
    handleSearch,
    venues,
    venueId,
    handleVenue,
    filtered,
    pagination,
    handleTableChange,
    clubs,
    columns,
    isLoading,
    isFetching,
    error,
    refetch,
    formOpen,
    editing,
    handleNew,
    handleFormClose,
    membersOf,
    handleMembersClose,
  } = useClubsHooks();

  if (error) {
    return (
      <div className="p-8">
        <QueryErrorAlert error={error} title="Couldn't load clubs" onRetry={refetch} />
      </div>
    );
  }
  return (
    <div className="p-8 space-y-5">
      <PageHeader
        title="Clubs"
        subtitle="Groups of regulars. Players join from the app; a session can be for one club's members only."
        actions={
          canWrite && (
            <Button onClick={handleNew}>
              <Plus />
              New club
            </Button>
          )
        }
      />
      <div className="bg-surface overflow-hidden" style={{ border: "1px solid var(--color-line)", borderRadius: "var(--radius-card)" }}>
        <div className="flex items-end justify-between gap-3 flex-wrap px-4.5 py-3.5" style={{ borderBottom: "1px solid var(--color-line)" }}>
          <div className="flex items-end gap-3 flex-wrap min-w-0">
            <FilterField label="Search">
              <SearchInput value={search} onChange={handleSearch} placeholder="Club name…" />
            </FilterField>
            {venues.length > 1 && (
              <FilterField label="Venue">
                <Select value={venueId || ALL} onValueChange={(v) => handleVenue(v === ALL ? "" : v)}>
                  <SelectTrigger className="h-10 w-48">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>All venues</SelectItem>
                    {venues.map((v) => (
                      <SelectItem key={v.venueId} value={v.venueId}>
                        {decodeHTML(v.name)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FilterField>
            )}
          </div>
          <RefreshButton onRefresh={refetch} isFetching={isFetching} />
        </div>
        {!isLoading && clubs.length === 0 ? (
          <p className="m-0 py-20 text-center" style={{ fontSize: 13.5, color: "var(--color-text-muted)" }}>
            {filtered ? "No clubs match" : "No clubs yet"}
          </p>
        ) : (
          <>
            <DataTable dataSource={clubs} columns={columns} rowKey="clubId" loading={isLoading} scroll={{ x: 800 }} />
            <PaginationFooter pagination={pagination} onChange={handleTableChange} noun="club" />
          </>
        )}
      </div>
      <ClubFormDrawer open={formOpen} onClose={handleFormClose} onSuccess={handleFormClose} entity={editing} />
      <ClubMembersSheet open={!!membersOf} clubId={membersOf} onClose={handleMembersClose} />
    </div>
  );
};

export default ClubsPage;
