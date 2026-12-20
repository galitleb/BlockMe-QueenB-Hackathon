console.log("BlockMe background service worker active");

chrome.runtime.onInstalled.addListener(() => {
  console.log("BlockMe extension installed/updated");
});