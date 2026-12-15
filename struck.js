const configuredUrl = import.meta.env.VITE_STRUCK_PLATFORM_URL?.trim();
const message = document.querySelector("#struck-message");
const link = document.querySelector("#struck-link");

if (configuredUrl) {
  try {
    const url = new URL(configuredUrl);
    if (url.protocol !== "https:") throw new Error("STRUCK-platformlinks moeten HTTPS gebruiken.");
    link.href = url.href;
    link.hidden = false;
    link.removeAttribute("aria-disabled");
    message.textContent = "De beveiligde platformlink is ingesteld.";
  } catch (error) {
    message.textContent = error instanceof Error ? error.message : "De ingestelde STRUCK-link is ongeldig.";
  }
}
