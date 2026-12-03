// What moves once the UI is in. Runs every frame of the film from about a second before the UI lands, by the film's
// time alone (never a timer). In scope:
//   s      seconds since it started, eased in (0 until then). As built it is 3.78 on the clip's last frame, so what
//          must come to rest there runs on Math.min(1, s / 3.78)
//   root   the page's root: set custom properties on it, and screen.css reads them. The raised glass copies live
//          outside the UI, so a property set on the UI itself would not reach them; on the root it does.
//   bump   bump(u): 0 at u = 0, 1 at u = .5, 0 at u = 1 (0 outside), a soft pulse
// Make the last frames show it mid-motion (the clip ends 3 s after the UI is in): a loop, a wave, a fill, a sheen.
root.style.setProperty('--sheen', ((s / 2.6) % 1).toFixed(4));                          // a light across the button, once a loop
root.style.setProperty('--flip', Math.min(1, Math.max(0, (s - 1.3) / .32)).toFixed(4));   // the second toggle turns on
