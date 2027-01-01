import { start } from "./app.ts";

// Leave scrolling, links and disclosure controls to the browser on this page.
window.addEventListener(
  "keydown",
  (event) => {
    if (location.hash !== "#credits") return;
    event.stopImmediatePropagation();
    if (event.key === "Escape") location.replace("#keyboard");
  },
  true,
);

start().catch((e) => {
  console.error(e);
  const status = document.querySelector("#status")!;
  status.textContent = "The 3D model couldn’t load. Try a current browser with WebGL 2 enabled.";
  if (HAS_RENDERS) status.insertAdjacentHTML("beforeend", ' <a href="renders.html">Open the renders</a>.');
  document
    .querySelectorAll<HTMLButtonElement | HTMLInputElement>("button,input")
    .forEach((control) => (control.disabled = true));
});
