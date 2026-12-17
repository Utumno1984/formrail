// Counts visits without cookies and without storing anything in the browser (ticket #1028). It sends the path of the
// page and the external page that linked to it, nothing else: what it does is described in privacy/, "How we count
// visits", and a test keeps the two in step.
(function () {
  var nav = navigator;
  // Only the published site, and never a page shown inside another one.
  if (location.hostname !== 'formrail.dev' || window.top !== window) return;
  if (nav.globalPrivacyControl || nav.doNotTrack === '1') return;
  // Set by the landing while it forwards an old Storybook link: the documentation counts that visit.
  if (window.storybookTarget) return;

  function send() {
    var url = 'https://formrail.goatcounter.com/count?p=' + encodeURIComponent(location.pathname);
    var referrer = document.referrer.split(/[?#]/)[0];
    if (referrer && referrer.indexOf(location.origin + '/') !== 0) url += '&r=' + encodeURIComponent(referrer);
    if (nav.sendBeacon && nav.sendBeacon(url)) return;
    fetch(url, { method: 'POST', mode: 'no-cors', keepalive: true, credentials: 'omit' }).catch(function () {});
  }

  // A page prerendered or opened in a background tab is counted when it is shown.
  if (document.visibilityState === 'visible') send();
  else document.addEventListener('visibilitychange', send, { once: true });
})();
