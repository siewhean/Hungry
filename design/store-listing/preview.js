const templates = document.querySelectorAll(".template");
const selectedFrame = new URLSearchParams(window.location.search).get("frame");
const status = document.querySelector(".status");

if (selectedFrame && [...templates].some((template) => template.id === selectedFrame)) {
  document.body.classList.add("export");
  for (const template of templates) template.hidden = template.id !== selectedFrame;
}

for (const template of templates) {
  const input = template.querySelector("input");
  const image = template.querySelector("img");
  const placeholder = template.querySelector(".capture p");
  let preview = "";

  input.addEventListener("change", () => {
    if (preview) URL.revokeObjectURL(preview);
    const file = input.files?.[0];
    preview = file ? URL.createObjectURL(file) : "";
    delete template.dataset.loaded;
    image.hidden = true;
    placeholder.hidden = false;
    if (!preview) {
      image.removeAttribute("src");
      return;
    }
    image.src = preview;
  });

  image.addEventListener("load", () => {
    if (image.getAttribute("src") !== preview) return;
    image.hidden = false;
    placeholder.hidden = true;
    template.dataset.loaded = "true";
    status.textContent = `Loaded ${template.getAttribute("aria-label")}.`;
  });

  image.addEventListener("error", () => {
    delete template.dataset.loaded;
    status.textContent = "Choose the original PNG or JPEG capture.";
  });
}
