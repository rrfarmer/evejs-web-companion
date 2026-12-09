// The job board window asked for from elsewhere: jobboard's open_freelance_project (a job's page in the window) and
// the job board service's open_browse_page (its browse page) and open_active_page (its Active page). PlayApp opens the
// window; the window takes the request.

import { createSignal, readonlySignal, type ReadableSignal } from "../store/signals.ts";
import type { DungeonOpportunityIdentity } from "../bridge/dungeonJobs.ts";

export interface JobBoardRequest { readonly n: number; readonly projectID: string | null; readonly corporationID: number | null; readonly page: "browse" | "active"; readonly dungeon?: DungeonOpportunityIdentity; readonly mercenaryOperationID?: string;
  /** open_browse_page(content_tag_id): the browse page filtered to the tag (FilteredPageController.set_content_tags). */
  readonly contentTag?: string; readonly missionAgentID?: number; readonly epicArcID?: number; readonly separateEpicArc?: boolean;
  readonly dailyGoalID?: string; readonly separateDailyGoal?: boolean;
  readonly corporationGoalID?: string; readonly separateCorporationGoal?: boolean;
  readonly separateFreelanceJob?: boolean; readonly separateMercenaryOperation?: boolean; readonly separateDungeon?: boolean }
const request = createSignal<JobBoardRequest | null>(null);
let serial = 0;
export const jobBoardRequests: ReadableSignal<JobBoardRequest | null> = readonlySignal(request);

/** A freelance job's page in the job board window (open_freelance_project); null for the browse page, or the Active
 * page where asked. */
export function openJobBoard(projectID: string | null = null, corporationID: number | null = null, page: "browse" | "active" = "browse"): void {
  request.set({ n: ++serial, projectID, corporationID, page });
}
export function openFreelanceJob(projectID: string, corporationID: number, separateFreelanceJob = false): void {
  request.set({ n: ++serial, projectID, corporationID, page: "browse", separateFreelanceJob });
}
/** get_job_board_service().open_browse_page(content_tag_id): the browse page with the tag as its filter. */
export function openJobBoardBrowse(contentTag: string): void {
  request.set({ n: ++serial, projectID: null, corporationID: null, page: "browse", contentTag });
}
export function openDungeonJob(dungeon: DungeonOpportunityIdentity, page: "browse" | "active" = "active", separateDungeon = false): void {
  request.set({ n: ++serial, projectID: null, corporationID: null, page, dungeon, separateDungeon });
}
export function openAgentMissionJob(missionAgentID: number): void {
  request.set({ n: ++serial, projectID: null, corporationID: null, page: "browse", missionAgentID });
}
export function openEpicArcJob(epicArcID: number, separateEpicArc = false): void {
  request.set({ n: ++serial, projectID: null, corporationID: null, page: "browse", epicArcID, separateEpicArc });
}
export function openDailyGoalJob(dailyGoalID: string, separateDailyGoal = false): void {
  request.set({ n: ++serial, projectID: null, corporationID: null, page: "browse", dailyGoalID, separateDailyGoal });
}
export function openCorporationGoalJob(corporationGoalID: string, separateCorporationGoal = false): void {
  request.set({ n: ++serial, projectID: null, corporationID: null, page: "browse", corporationGoalID, separateCorporationGoal });
}
export function openMercenaryOperation(mercenaryOperationID: string, separateMercenaryOperation = false): void {
  request.set({ n: ++serial, projectID: null, corporationID: null, page: "browse", mercenaryOperationID, separateMercenaryOperation });
}

/** The window has taken the request. */
export function serveJobBoardRequest(n: number): void {
  if (request.get()?.n === n) request.set(null);
}
