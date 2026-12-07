"use strict";

const RULES = Object.freeze([
  {
    id: "offline-sync",
    access: "authenticated",
    pattern: /^\/sync(?:\/|$)/i,
  },
  {
    id: "university-education-requirements",
    access: "module",
    module: "pedagogy",
    pattern: /^\/api\/(?:university\/)?(?:grade-windows|timetable-models|timetables|secretariats|enrollment-online)(?:\/|$)/i,
  },
  {
    id: "private-static",
    access: "authenticated",
    pattern: /^\/(?:images|assets|videos)(?:\/|$)/i,
  },
  {
    id: "tenant-branding",
    access: "module",
    module: "settings",
    pattern: /^\/api\/tenant\/branding(?:\/|$)/i,
  },
  {
    id: "hr-workspace",
    access: "app",
    app: "hr",
    pattern: /^\/api\/hr(?:\/|$)/i,
  },
  {
    id: "desktop-sync",
    access: "authenticated",
    pattern: /^\/sync(?:\/|$)/i,
  },
  {
    id: "self-profile",
    access: "self",
    pattern: /^\/(?:token|logout|session|api\/session|api\/me\/language|eduallsingleuserdata|eduallgetcurrentuserdata|eduallgetuseraccess|eduallsingleuserchilds|eduallsingleuserstudentaccountsget|eduallgetsingleuserinstitutesteacheraccounts|eduallchangecurrentuserinformation|eduallprofilepictureupdate|eduallprofilecoverimageupdate|eduallchnagecurrentuserpassword)(?:\/|$)/i,
  },
  {
    id: "social-feed",
    access: "authenticated",
    pattern: /^\/eduall(?:getcurrentuiserposts|getpostsbyusercontactsandfollowers)(?:\/|$)/i,
  },
  {
    id: "library",
    access: "module",
    module: "library",
    pattern: /(?:library|book|rack|bookcase|borrow|scientific|publication|scipub|reader|loan|reservation)/i,
  },
  {
    id: "finance",
    access: "module",
    module: "finance",
    pattern: /(?:finance|payment|invoice|fees?|fine|multas?|coins?|balance|expense|cash|payroll|vendus|billing|discount|sale|product|receipt|debt|salary|payable|receivable|bordereau|^\/vd$)/i,
  },
  {
    id: "transport",
    access: "module",
    module: "transport",
    pattern: /(?:transport|vehicle|driver|bus|route|passenger)/i,
  },
  {
    id: "principal-portal",
    access: "module",
    module: "settings",
    pattern: /^\/api\/principal-portal(?:\/|$)/i,
  },
  {
    id: "academic-operations",
    access: "module",
    module: "pedagogy",
    pattern: /(?:cicles?|services?|providers?|provenance|enrolloperation|admission|referral|documents?center|frequencyterm|performancemap|certificate|qualification|transfer-guide|final-pauta|task|project|comment|digitalcontent|album|sms|saft|customer|statebycountry|enronllment|ctnavlpoint|facult)/i,
  },
  {
    id: "academic-documents",
    access: "module",
    module: "pedagogy",
    pattern: /(?:files?|titles?|headers?)/i,
  },
  {
    id: "ai-settings",
    access: "module",
    module: "settings",
    pattern: /(?:geminiallconversations)/i,
  },
  {
    id: "administration",
    access: "module",
    module: "settings",
    pattern: /(?:user|account|system|institute|employee|access|permission|department|role|jobtitle|filemanager|contacts?|feedback|api\/sync|deleted-items|registermanager|availableapps|uiserposts|changeserverinternetstatus|adsregister)/i,
  },
  {
    id: "pedagogy",
    access: "module",
    module: "pedagogy",
    pattern: /(?:student|class|faculty|teacher|subject|course|academic|note|exam|attendance|enrollment|parent|lesson|calendar|suspension|rfid|report|pedagog|declaration|portaria|request|schedule|timing|semester|quarter|assessment|evaluation|discipline|grade|marks?)/i,
  },
  {
    id: "portal",
    access: "module",
    module: "portal",
    pattern: /(?:news|feed|chat|notification|blog|jobs|mail|stor(?:y|ies)|communities|follows?)/i,
  },
  {
    id: "settings",
    access: "module",
    module: "settings",
    pattern: /(?:config|theme|appearance|settings|debug|health|logs?|audit|auditory)/i,
  },
]);

const MODULE_ACCESS_COLUMNS = Object.freeze({
  pedagogy: "ed_user_access_pedagogicalarea",
  institute: "ed_user_access_myinstitute",
  portal: "ed_user_access_portal",
  secretary: "ed_user_access_secretary",
  settings: "ed_user_access_configuration",
  finance: "ed_user_access_finances",
  library: "ed_user_access_library",
  transport: "ed_user_access_transportation",
  others: "ed_user_access_others",
});

function actionFor(method, pathname) {
  const verb = String(method || "GET").toUpperCase();
  const path = String(pathname || "");
  if (verb === "GET") {
    return /(?:export|report|pdf|print|download|generate)/i.test(path)
      ? "export"
      : "read";
  }
  if (verb === "POST") {
    return /(?:approve|confirm|validate|decide|toggle|lift)/i.test(path)
      ? "approve"
      : "create";
  }
  if (verb === "PUT" || verb === "PATCH") {
    return /(?:delete|remove|cancel|disable|archive)/i.test(path)
      ? "delete"
      : "edit";
  }
  if (verb === "DELETE") return "delete";
  return "read";
}

function matchRoutePermission(method, rawPath) {
  const pathname = String(rawPath || "/").split("?")[0];
  const rule = RULES.find((candidate) => candidate.pattern.test(pathname));
  if (!rule) return null;
  return {
    id: rule.id,
    access: rule.access,
    module: rule.module || null,
    app: rule.app || null,
    action: actionFor(method, pathname),
  };
}

module.exports = {
  MODULE_ACCESS_COLUMNS,
  RULES,
  actionFor,
  matchRoutePermission,
};
