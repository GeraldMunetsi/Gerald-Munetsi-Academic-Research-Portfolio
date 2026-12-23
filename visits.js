/* ============================================================
   Private visit counter (GoatCounter, no cookies)
   The numbers are only visible after signing in at
   https://geraldmunetsi.goatcounter.com. Never put that password here:
   this repo is public.
   ============================================================ */
(function () {
  "use strict";

  // The account name chosen at https://www.goatcounter.com/signup
  var ACCOUNT = "geraldmunetsi";

  // Only the real website counts, not local previews or copies of the repo.
  var HOSTS = ["geraldmunetsi.co.uk", "www.geraldmunetsi.co.uk"];

  // GoatCounter's own "don't count this browser" flag.
  var OPT_OUT_KEY = "skipgc";

  function isOptedOut() {
    try { return localStorage.getItem(OPT_OUT_KEY) === "t"; }
    catch (e) { return false; }
  }

  /* ---------- Footer switch ---------- */
  var button = document.getElementById("visitsToggle");
  function showState() {
    if (button) button.textContent = isOptedOut() ? "Count my visits" : "Don’t count my visits";
  }
  if (button) {
    button.addEventListener("click", function () {
      try {
        if (isOptedOut()) localStorage.removeItem(OPT_OUT_KEY);
        else localStorage.setItem(OPT_OUT_KEY, "t");
      } catch (e) { /* storage is blocked, so there is nowhere to keep the choice */ }
      showState();
    });
  }
  showState();

  /* ---------- Count ---------- */
  if (HOSTS.indexOf(location.hostname) === -1 || isOptedOut()) return;

  // GoatCounter counts a visitor once per path. Every page reports the same path,
  // so someone who opens the home page and the blog is one visit, not two.
  window.goatcounter = { path: "/", title: "Website" };

  var s = document.createElement("script");
  s.async = true;
  s.src = "https://gc.zgo.at/count.js";
  s.setAttribute("data-goatcounter", "https://" + ACCOUNT + ".goatcounter.com/count");
  document.body.appendChild(s);
})();
