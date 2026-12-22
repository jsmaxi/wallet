// Sets light or dark before the page is drawn, so that it does not flash in the other one.
// The choice made with the button is kept in this browser. Without one, the device's setting counts.
(function () {
  var saved = null;
  try {
    saved = localStorage.getItem('demo-site/theme');
  } catch (error) {
    // No storage here. The device's setting is used.
  }
  var dark = saved === 'dark' || (saved !== 'light' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
})();
