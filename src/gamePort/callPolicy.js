"use strict";

// The pilot's base RPC policy. This lives with the game-port implementation
// so regenerating another transport's manifest cannot grant a pilot access.
// Each entry still passes through retailForm, the write policy and binding
// checks. Internal calls and table metadata alone do not grant access.
const { GAME_PORT_ONLY_CALLS } = require("./retailCalls");

const services = {
  LPStoreMgr: ["GetAvailableOffersFromCorp", "TakeOfferForCharacter", "TakeOfferForCorporation"],
  LPSvc: [
    "ExchangeConcordLP", "GetAllMyCharacterWalletLPBalances", "GetAllMyCorporationWalletLPBalances",
    "GetAvailableOffersFromCorp", "GetLPExchangeRates", "GetLPsForCharacter",
    "TransferLPFromMyCorpWalletToOtherCorp", "TransferLPFromMyWalletToOtherCorp",
  ],
  abyssalMgr: [
    "AbyssalEndGateActivation", "AbyssalEntranceDeployment", "AbyssalEntranceGateActivation",
    "AbyssalGateActivation", "ClientIsReady",
  ],
  accessGroupBookmarkMgr: [
    "AddFolder", "BookmarkStaticLocation", "DeleteBookmarks", "DeleteFolder", "GetFolderInfo",
    "GetMyActiveBookmarks", "MoveBookmarksToFolderAndSubfolder", "SearchFoldersWithAdminAccess", "UpdateBookmark",
    "UpdateFolder",
  ],
  account: [
    "GetCashBalance", "GetDefaultContactCost", "GetEntryTypes", "GetJournal", "GetTransactions",
    "GetWalletDivisionsInfo", "GiveCash", "GiveCashFromCorpAccount", "SetContactCost",
  ],
  agentMgr: [
    "DoAction", "GetAgentByID", "GetAgentLocationWrap", "GetAgentStaticInfo", "GetAgents",
    "GetCompletedCareerAgentIDs", "GetDungeonShipRestrictions", "GetEntryPoint", "GetInfoServiceDetails",
    "GetMissionBriefingInfo", "GetMissionJournalInfo", "GetMissionKeywords", "GetMissionObjectiveInfo",
    "GetMyEpicArcStatus", "GetMyJournalDetails", "GetSolarSystemOfAgent", "GetStandingGainsForMission",
    "GotoLocation", "MachoBindObject", "RemoveOfferFromJournal", "WarpToAgentInSpace", "WarpToLocation",
  ],
  allianceFittingMgr: ["GetFittings"],
  allianceRegistry: [
    "AddAllianceContact", "AddBulletin", "DeclareExecutorSupport", "DeleteRelationship", "GetAlliance",
    "GetAllianceContacts", "GetAllianceMembers", "GetAllianceMembersOlderThan", "GetAlliancePublicInfo",
    "GetApplications", "GetBillBalance", "GetBills", "GetBulletins", "GetCapitalSystemInfo", "GetDaysInAlliance",
    "GetEmploymentRecord", "GetPrimeTimeInfo", "GetRankedAlliances", "GetRelationships", "PayBill",
    "SetCapitalSystem", "SetPrimeHour", "SetRelationship", "UpdateAlliance", "UpdateApplication",
  ],
  beyonce: [
    "BookmarkLocation", "BookmarkScanResult", "CmdAbandonLoot", "CmdAlignTo", "CmdDock", "CmdFleetTagTarget",
    "CmdFollowBall", "CmdGotoBookmark", "CmdGotoPoint", "CmdJumpThroughFleet", "CmdOrbit", "CmdSetSpeedFraction",
    "CmdStargateJump", "CmdStop", "CmdWarpToStuff", "CmdWarpToStuffAutopilot", "GetFormations", "MachoBindObject",
  ],
  blueprintManager: ["GetBlueprintData", "GetBlueprintDataByOwner"],
  bountyProxy: [
    "AddToBounty", "CancelSellKillRight", "GetBounties", "GetBountiesAndKillRights", "GetKillRightsOnCharacters",
    "GetMyBounties", "GetMyKillRights", "GetTopAllianceBounties", "GetTopCorpBounties", "GetTopPilotBounties",
    "SearchCharBounties", "SellKillRight",
  ],
  calendarMgr: [
    "CreateAllianceEvent", "CreateCorporationEvent", "CreatePersonalEvent", "DeleteEvent", "EditAllianceEvent",
    "EditCorporationEvent", "EditPersonalEvent", "GetResponsesForCharacter", "GetResponsesToEvent",
    "SendEventResponse", "UpdateEventParticipants",
  ],
  calendarProxy: ["GetEventDetails", "GetEventList"],
  charFittingMgr: [
    "DeleteFitting", "DeleteManyFittings", "GetFittings", "SaveManyFittings", "UpdateNameAndDescription",
  ],
  charMgr: [
    "AddContact", "AddOwnerNote", "BlockOwners", "DeleteContacts", "EditContactsRelationshipID", "EditOwnerNote",
    "GetCharacterCreationDate", "GetCharacterDescription", "GetCloneInfo", "GetCohortsForCharacter",
    "GetContactList", "GetHomeStation", "GetHomeStationRow", "GetNote", "GetOwnerNote", "GetOwnerNoteLabels",
    "GetPaperdollState", "GetPrivateInfoOnCorpChange", "GetPublicInfo", "GetPublicInfo3",
    "GetRecentShipKillsAndLosses", "GetSettingsInfo", "ListStationItems", "ListStations", "LogSettings",
    "MachoBindObject", "RemoveOwnerNote", "SetActivityStatus", "SetCharacterDescription", "SetNote", "UnblockOwners",
  ],
  charUnboundMgr: [
    "CancelCharacterDeletePrepare", "CreateCharacterWithDoll", "GetCharCreationInfo", "GetCharacterInfo",
    "GetCharacterLockType", "GetCharacterSelectionData", "GetCohortsForUser", "GetNumCharacters",
    "GetQAStarterSystemIDs", "GetValidRandomName", "SelectCharacterID", "ToggleValidation",
    "UpdateCharacterBloodline", "UpdateCharacterGender", "ValidateNameEx",
  ],
  contractProxy: [
    "AcceptContract", "CollectMyPageInfo", "CompleteContract", "CreateContract", "DeleteContract",
    "DeleteContractNotification", "DeleteMultipleContracts", "DeleteNotification", "FinishAuction",
    "GM_ExpireContract", "GetContract", "GetContractListForOwner", "GetCourierContractFromItemID",
    "GetItemsInContainer", "GetItemsInDockableLocation", "GetLoginInfo", "GetMyBids", "GetMyContractEscrow",
    "GetMyCurrentContractList", "GetMyExpiredContractList", "GetNumItemsInContainers", "NumOutstandingContracts",
    "PlaceBid", "SearchContracts", "SplitStack",
  ],
  corpFittingMgr: ["GetCommunityFittings", "GetFittings", "SaveManyFittings"],
  corpRegistry: [
    "AddBulletin", "AddCorporateContact", "AddCorporation", "ApplyToJoinAlliance", "AssignLabels", "CanBeKickedOut",
    "CanLeaveCurrentCorporation", "CharGetAllyBaseCost", "CreateAlliance", "CreateLabel", "DeclareWarAgainst",
    "DeleteAllianceApplication", "DeleteBulletin", "DeleteLabel", "DeleteTitle", "DoesCorpRestrictCorpMails",
    "DoesMyCorpAcceptStructures", "EditContactsRelationshipID", "EditCorporateContact", "EditLabel",
    "ExecuteActions", "GetAggressionSettings", "GetAllianceApplications", "GetApplications", "GetBulletins",
    "GetCorpWelcomeMail", "GetCorporateContacts", "GetCorporation", "GetEveOwners", "GetInfoWindowDataForChar",
    "GetLabels", "GetMember", "GetMemberIDsByQuery", "GetMemberIDsWithMoreThanAvgShares", "GetMemberTrackingInfo",
    "GetMemberTrackingInfoSimple", "GetMembersByIds", "GetMembersPaged", "GetMyApplications", "GetMyOldApplications",
    "GetNumberOfPotentialCEOs", "GetOldApplications", "GetPendingAutoKicks", "GetRecentKills", "GetRecentLosses",
    "GetShareholders", "GetSharesByShareholder", "GetStructureReinforceDefault", "GetSuggestedAllianceShortNames",
    "GetSuggestedTickerNames", "GetTitles", "InsertApplication", "InsertInvitation", "KickOutMember",
    "KickOutMembers", "MoveCompanyShares", "MovePrivateShares", "PayoutDividend",
    "RegisterNewAcceptStructureSettings", "RegisterNewAggressionSettings", "RegisterNewCorpMailRestrictionSettings",
    "RemoveCorporateContacts", "RemoveLabels", "ResignFromCEO", "SetAccountKey", "SetCorpWelcomeMail",
    "SetStructureReinforceDefault", "UpdateApplicationOffer", "UpdateBulletin", "UpdateBulletinOrder",
    "UpdateCorporation", "UpdateCorporationAbilities", "UpdateDivisionNames", "UpdateLogo", "UpdateMember",
    "UpdateMembers", "UpdateTitle", "UpdateTitles",
  ],
  corpStationMgr: ["DoStandingCheckForStationService", "MoveCorpHQHere"],
  corpmgr: [
    "AuditMember", "GetAggressionSettings", "GetAggressionSettingsForCorps", "GetAssetInventory",
    "GetAssetInventoryForLocation", "GetCorporationIDForCharacter", "GetCorporations", "GetPublicInfo",
    "SearchAssets",
  ],
  crimewatch: [
    "GetCharacterSecurityStatus", "GetClientStates", "GetMySecurityStatus", "GetSecurityStatusTransactions",
    "SetSafetyLevel",
  ],
  dogmaIM: [
    "Activate", "AddTarget", "CancelAddTarget", "ChangeDroneSettings", "ClearTargets", "CreateNewbieShip",
    "Deactivate", "DestroyImplant", "DestroyWeaponBank", "FullyDescribeAttribute", "GetAllInfo",
    "GetCharacterAttributes", "GetDroneSettingAttributes", "GetLayerDamageValuesByItems", "GetLocationInfo",
    "GetRequiredSkillLevels", "GetTargeters", "GetTargets", "InitiateModuleRepair", "InitiateModuleRepairMany",
    "InjectImplant", "InjectSkillIntoBrain", "ItemGetInfo", "LaunchProbes", "LinkAllWeapons", "LinkWeapons",
    "LoadAmmo", "MachoBindObject", "MergeModuleGroups", "Overload", "OverloadRack", "PeelAndLink",
    "QueryAllAttributesForItem", "QueryAttributeValue", "RemoveTarget", "RemoveTargets", "SetModuleOnline",
    "ShipGetInfo", "ShipOnlineModules", "StopModuleRepair", "StopOverload", "StopOverloadRack", "TakeModuleOffline",
    "UnlinkAllModules", "UnlinkModule", "UnloadAmmo", "UseBooster",
  ],
  entity: [
    "CmdAbandonDrone", "CmdEngage", "CmdMineRepeatedly", "CmdReconnectToDrones", "CmdReturnBay", "CmdReturnHome",
    "CmdSalvage", "MachoBindObject",
  ],
  essMgr: [
    "AttemptLinkToMainBank", "AttemptLinkToReserveBank", "GetDataForClientSolarSystem",
    "GetMainBankTheftsForClientSolarSystem", "GetReserveBankTheftsForClientSolarSystem",
    "IsClientLinkedToReserveBank", "RequestMainBankUnlink", "RequestReserveBankUnlink", "RequestUnlockReserveBank",
  ],
  facilityManager: ["GetFacilities", "GetFacilityLocations", "GetMaxActivityModifiers"],
  fighterMgr: [
    "CmdAbandonFighter", "CmdActivateAbilitySlots", "CmdDeactivateAbilitySlots", "CmdScoopAbandonedFighterFromSpace",
    "ExecuteMovementCommandOnFighters", "LaunchFightersFromTubes", "LoadFightersToTube", "RecallFightersToTubes",
    "UnloadTubeToFighterBay",
  ],
  fleetMgr: [
    "AddToWatchlist", "BroadcastToBubble", "BroadcastToSystem", "ForceLeaveFleet", "RegisterForDamageUpdates",
    "RemoveFromWatchlist",
  ],
  fleetObjectHandler: [
    "AcceptInvite", "CreateFleet", "CreateSquad", "CreateWing", "DisbandFleet", "GetFleetComposition",
    "GetInitState", "GetJoinRequests", "GetMotd", "GetWings", "Init", "Invite", "KickMember", "LeaveFleet",
    "MachoBindObject", "MakeLeader", "MassInvite", "MoveMember", "Reconnect", "RejectInvite", "SendBroadcast",
    "SetMotdEx", "SetOptions", "UpdateMemberInfo",
  ],
  fleetProxy: [
    "AddFleetFinderAdvert", "ApplyToJoinFleet", "GetAvailableFleetAds", "GetMyFleetFinderAdvert",
    "RemoveFleetFinderAdvert", "UpdateAdvertInfo",
  ],
  inSpaceCompressionMgr: ["CompressItemInSpace"],
  industryManager: [
    "CancelJob", "CompleteJob", "CompleteManyJobs", "GetJob", "GetJobCounts", "GetJobsByOwner", "InstallJob",
  ],
  industryMonitor: ["ConnectJob", "DisconnectJob"],
  insuranceSvc: [
    "GetContractForShip", "GetContracts", "GetInsurancePrice", "GetInsurancePrices", "InsureShip", "UnInsureShip",
  ],
  invbroker: [
    "Add", "AssembleCargoContainer", "BreakPlasticWrap", "DeliverToCorpHangar", "DeliverToCorpMember",
    "DestroyFitting", "FitFitting", "GetAvailableTurretSlots", "GetCapacity", "GetContainerContents",
    "GetDamageForCrystals", "GetInventory", "GetInventoryFromId", "GetItem", "GetItemDescriptor", "GetItems",
    "ImportExportWithPlanet", "List", "ListByFlags", "ListDroneBay", "ListFighterBay", "MachoBindObject", "MultiAdd",
    "MultiMerge", "SetLabel", "StackAll", "StripFitting", "TrashItems",
  ],
  jumpCloneSvc: [
    "AcceptShipCloneInstallation", "CancelShipCloneInstallation", "CloneJump", "DestroyInstalledClone",
    "GetCloneState", "GetNumClonesInPilotsStructure", "GetPriceForClone", "GetShipCloneState",
    "GetStationCloneState", "InstallCloneInStation", "InstallCloneInStructure", "OfferShipCloneInstallation",
    "SetJumpCloneName", "ValidateInstallJumpClone",
  ],
  killRightMgr: ["ActivateKillRight", "BuyKillRight"],
  lookupSvc: [
    "LookupCharacters", "LookupCorporations", "LookupEvePlayerCharacters", "LookupFactions",
    "LookupKnownLocationsByGroup", "LookupNoneNPCAccountOwners", "LookupOwners", "LookupPCOwners",
    "LookupWarableCorporationsOrAlliances",
  ],
  mailMgr: [
    "AssignLabels", "CreateLabel", "DeleteLabel", "DeleteMail", "EditLabel", "EmptyTrash", "GetBody", "GetLabels",
    "GetMailHeaders", "MarkAllAsRead", "MarkAsRead", "MarkAsUnread", "MoveAllToTrash", "MoveFromTrash",
    "MoveToTrash", "RemoveLabels", "SendMail", "SyncMail",
  ],
  mailingListsMgr: ["Create", "GetInfo", "GetJoinedLists", "GetMembers", "GetSettings", "Join", "Leave"],
  map: [
    "GetAllRoamingWeatherSystems", "GetBeaconCount", "GetConstellationLPData", "GetCurrentSovData",
    "GetDeadspaceAgentsMap", "GetDeadspaceComplexMap", "GetFacWarZoneInfo", "GetHistory", "GetIncursionGlobalReport",
    "GetMyExtraMapInfo", "GetMyExtraMapInfoAgents", "GetRecentSovActivity", "GetSecurityModifiedSystems",
    "GetSolarSystemVisits", "GetSolarsystemItems", "GetStationCount", "GetStationInfo", "GetSystemsInIncursions",
  ],
  config: ["GetOldStationData"],
  marketProxy: [
    "BuyMultipleItems", "CancelCharOrder", "CharGetTransactions", "CorpGetTransactions", "GetCharEscrow",
    "GetCharOrders", "GetCorporationOrders", "GetHistoryForManyTypeIDs", "GetMarketOrderHistory",
    "GetNewPriceHistory", "GetOldPriceHistory", "GetOrders", "GetPlexBest", "GetPlexHistory",
    "GetPlexNewPriceHistory", "GetPlexOldPriceHistory", "GetPlexOrders", "GetRegionBest", "GetStationAsks",
    "GetSystemAsks", "ModifyCharOrder", "ModifyPlexCharOrder", "PlaceBuyOrder", "PlaceMultiSellOrder",
    "PlacePlexSellOrder", "StartupCheck",
  ],
  miningScanMgr: ["perform_scan"],
  notificationMgr: [
    "DeleteAllNotifications", "DeleteGroupNotifications", "DeleteNotifications", "GetAllNotifications",
    "GetByGroupID", "GetUnprocessed", "LogNotificationInteraction", "MarkAllAsProcessed", "MarkAsProcessed",
    "MarkGroupAsProcessed",
  ],
  officeManager: ["GetMyCorporationsOffices"],
  onlineStatus: ["GetInitialState", "GetOnlineStatus", "Prime"],
  petitioner: [
    "CancelPetition", "CreatePetition", "GetCategories", "GetCategoryHierarchicalInfo", "GetMyPetitionsEx",
    "GetPetitionMessages", "GetUnreadMessages", "GetZendeskJwtLink", "IsZendeskEnabled", "MayPetition",
    "PetitionerChat",
  ],
  planetMgr: [
    "DeleteLaunch", "GetCommandPinsForPlanet", "GetExtractorsForPlanet", "GetFullNetworkForOwner",
    "GetMyLaunchesDetails", "GetPlanetInfo", "GetPlanetResourceInfo", "GetPlanetsForChar", "GetProgramResultInfo",
    "GetResourceData", "MachoBindObject", "UserAbandonPlanet", "UserLaunchCommodities", "UserTransferCommodities",
    "UserUpdateNetwork",
  ],
  planetOrbitalRegistryBroker: ["GetTaxRate"],
  pvpFilamentMgr: [
    "AbyssalPVPEndGateActivation", "GetActiveEvents", "GetAllEvents", "GetCharacterStatistics", "GetLeaderboard",
    "GetMostRecentEvent", "GetNextEventDate", "JoinPVPQueue", "LeavePVPQueue",
  ],
  repairSvc: ["GetRepairQuotes", "RepairItems"],
  reprocessingSvc: ["GetQuotes", "MachoBindObject", "Reprocess"],
  scanMgr: [
    "ConeScan", "DestroyProbe", "GetFullState", "GetScanTargetID", "GetSystemScanMgr", "ReconnectToLostProbes",
    "RecoverProbes", "RequestScans", "SetActivityState", "SetProbeDestination", "SetProbeRangeStep",
    "SignalTrackerRegister",
  ],
  ship: [
    "AssembleShip", "Board", "BoardStoredShip", "ConfigureShip", "Drop", "Eject", "FitShips", "GetShipConfiguration",
    "Jettison", "LaunchDrones", "LaunchFromContainer", "LaunchFromShip", "LeaveShip", "MachoBindObject",
    "SafeLogoff", "Scoop", "ScoopDrone", "ScoopToFleetHangar", "ScoopToMobileDepotHold", "StoreVessel", "Undock",
  ],
  skillHandler: [
    "AbortTraining", "ApplyFreeSkillPoints", "CharStartTrainingSkill", "CheckInjectionConstraints",
    "CombineSkillInjector", "ExtractSkills", "GetAllSkills", "GetAttributes", "GetBoosters",
    "GetDiminishedSpFromInjectors", "GetFreeSkillPoints", "GetImplants", "GetRespecInfo", "GetSkillChangesForISIS",
    "GetSkillHistory", "GetSkillPoints", "GetSkillQueue", "GetSkills", "InjectSkillIntoBrain", "InjectSkillpoints",
    "RespecCharacter", "SplitSkillInjector",
  ],
  skillMgr: ["SaveNewQueue"],
  skillMgr2: ["GetMySkillHandler"],
  slash: ["SlashCmd"],
  sovMgr: [
    "AcquireSkyhooks", "DestroySkyhooks", "GetInfrastructureHubInfo", "GetSovHubFuelAccessGroup",
    "GetSovStructuresInfoForLocalSolarSystem", "GetSovStructuresInfoForSolarSystem", "GetSystemSovereigntyInfo",
    "IsOnLocalSovHubFuelAccessGroup", "SetSovHubFuelAccessGroup",
  ],
  standingMgr: ["GetCharStandings", "GetCorpStandings", "GetStandingCompositions", "GetStandingTransactions"],
  station: ["GetGuests"],
  stationSvc: ["GetStationItemBits"],
  structureAssetSafety: [
    "GetItemsInSafetyForCharacter", "GetItemsInSafetyForCorp", "GetStructuresICanDeliverTo", "GetWrapNames",
    "MoveCorpAssetsToSafety", "MovePersonalAssetsToSafety", "MoveSafetyWrapToStructure",
  ],
  structureDirectory: [
    "CheckMyDockingAccessToStructures", "GetCorporationStructures", "GetJumpBridgesWithMyAccess",
    "GetMyAccessibleOnlineCynoBeaconStructures", "GetMyCorporationStructures", "GetMyDockableStructures",
    "GetSolarSystemsWithBeacons", "GetStructureDescription", "GetStructureInfo", "GetStructureMapData",
    "GetValidWarHQs", "SetStructureDescription",
  ],
  structureJumpBridgeMgr: ["CmdJumpThroughStructureStargate", "GetJbStructureDestination"],
  warRegistry: [
    "AcceptAllyNegotiation", "AcceptSurrender", "CreateSurrenderNegotiation", "CreateWarAllyOffer",
    "DeclineAllyOffer", "DeclineSurrender", "GetNegotiations", "GetWarNegotiation", "GetWars",
    "IsAllianceOrCorpLocal", "RetractMutualWar", "RetractWarAllyOffer", "SetOpenForAllies",
  ],
  warStatisticMgr: ["GetKillMail"],
  warsInfoMgr: [
    "GetPublicWarInfo", "GetTop50", "GetWarsByOwnerID", "GetWarsByOwners", "GetWarsForStructure",
    "GetWarsRequiringAssistance",
  ],
};

const BASE_PILOT_CALLS = Object.freeze(Object.entries(services).flatMap(
  ([service, methods]) => methods.map(method => service + "." + method),
));

function pilotCallSet() {
  return new Set([...BASE_PILOT_CALLS, ...GAME_PORT_ONLY_CALLS]);
}

module.exports = { BASE_PILOT_CALLS, pilotCallSet };
