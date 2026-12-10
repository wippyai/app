/**
 * KNOWN PHASE 1 LIMIT, not an approval defect. A delegation makes a workflow, and its state
 * page (wippy/dataflow, "Workflow state app") renders as an artifact. A session with tool
 * approval is protected (EE2-2712), and in Phase 1 registered pages stay isolated in protected
 * sessions: an opaque origin and no credentials. The page then fetches the API with origin
 * "null", the server refuses the CORS request, and the console shows the errors below. They
 * can arrive seconds after the test body ends, so the allowance stays in force until the
 * check at teardown and does not require them. Each pattern names the URL or the isolated
 * frame (`about:srcdoc`). The Host's own `components/list` request runs in the Host frame, so
 * a failure of it there is not covered and still fails the test. EE2-2915 removes the
 * allowance.
 */
const isolatedApiUrl = String.raw`\S*\/api\/(?:v1\/dataflows\/[^/\s']+\/nodes|public\/components\/list\?auto_register=true)`

export const ISOLATED_WORKFLOW_PAGE_ERRORS: readonly RegExp[] = [
  // Chromium.
  new RegExp(String.raw`console error: Access to (?:fetch|XMLHttpRequest) at '${isolatedApiUrl}' from origin 'null' has been blocked by CORS policy.* \(at about:srcdoc\)$`),
  new RegExp(String.raw`console error: Failed to load resource: net::ERR_FAILED \(at ${isolatedApiUrl}\)$`),
  new RegExp(String.raw`request failed: GET ${isolatedApiUrl} \(net::ERR_FAILED\) in frame about:srcdoc$`),
  // The message carries the stack of the page's own code, so it spans lines. The fetch
  // error is worded by the browser: Chromium, WebKit, Firefox. WebKit reports this call of
  // the isolated frame against the page that holds the chat: the chat route, or the
  // Attention tracer page of the availability suite.
  /console error: Failed to fetch dataflow data: TypeError: (?:Failed to fetch|Load failed|NetworkError when attempting to fetch resource\.)[\s\S]* \(at (?:about:srcdoc|https?:\/\/[^/\s]+\/(?:chat\/[^/\s]+|home\/attention-tracer))\)$/,
  // WebKit words the same refusal as below. Its CORS line has no source and no URL; "Origin
  // null" names the isolated page, the only opaque-origin frame of this run. The status codes
  // are the server's answers to the two refused requests: 204 for the preflight of the nodes
  // read and 200 for the component list (Firefox reports the same codes). Any other code
  // still fails the test.
  /console error: Origin null is not allowed by Access-Control-Allow-Origin\. Status code: (?:200|204)$/,
  new RegExp(String.raw`console error: Failed to load resource: Origin null is not allowed by Access-Control-Allow-Origin\. Status code: \d+ \(at ${isolatedApiUrl}\)$`),
  new RegExp(String.raw`request failed: GET ${isolatedApiUrl} \(Origin null is not allowed by Access-Control-Allow-Origin\. Status code: \d+\) in frame about:srcdoc$`),
  new RegExp(String.raw`page error: ${isolatedApiUrl} due to access control checks\.$`),
  // Firefox: the refused preflight or response, the request that then did not complete, and
  // the failed request of the isolated frame.
  new RegExp(String.raw`console error: \[JavaScript Error: "Cross-Origin Request Blocked: The Same Origin Policy disallows reading the remote resource at ${isolatedApiUrl}\. \(Reason: CORS (?:header ‘Access-Control-Allow-Origin’ missing|request did not succeed)\)\. Status code: (?:\d+|\(null\))\."\] \(at about:srcdoc\)$`),
  new RegExp(String.raw`request failed: GET ${isolatedApiUrl} \(NS_ERROR_DOM_BAD_URI\) in frame about:srcdoc$`),
]

/** Covers the errors of the isolated Workflow state page of a delegation (EE2-2915). */
export function allowIsolatedWorkflowPage(capture: { allow: (...patterns: RegExp[]) => void }) {
  capture.allow(...ISOLATED_WORKFLOW_PAGE_ERRORS)
}
