(function () {
  "use strict";

  const input = document.getElementById("file-input");
  const dropZone = document.getElementById("drop-zone");
  const chooseButton = document.getElementById("choose-button");
  const working = document.getElementById("working");
  const workingText = document.getElementById("working-text");
  const error = document.getElementById("error");
  const result = document.getElementById("result");
  const filesList = document.getElementById("files-list");
  const disclaimerDialog = document.getElementById("disclaimer-dialog");
  const acknowledgeDisclaimer = document.getElementById("acknowledge-disclaimer");
  const cancelDisclaimer = document.getElementById("cancel-disclaimer");
  let entries = [];
  let pendingFiles = null;

  function baseName(fileName) {
    return fileName.replace(/\.ptf$/i, "") || "MaxSea track";
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function setBusy(busy) {
    working.hidden = !busy;
    chooseButton.disabled = busy;
    dropZone.setAttribute("aria-busy", String(busy));
  }

  function segmentCount(data) {
    return data.tracks.reduce((sum, track) => sum + track.segments.length, 0);
  }

  function timeRange(data) {
    const times = [];
    data.tracks.forEach((track) => track.segments.forEach((segment) => segment.forEach((point) => {
      if (point.time) times.push(point.time);
    })));
    if (!times.length) return "No timestamps";
    times.sort();
    return times[0] === times[times.length - 1] ? times[0] : `${times[0]} → ${times[times.length - 1]}`;
  }

  function download(entry) {
    const url = URL.createObjectURL(new Blob([entry.gpx], { type: "application/gpx+xml;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = entry.outputName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function renderPreview(entry) {
    const preview = document.getElementById("preview");
    preview.replaceChildren();
    if (!entry) {
      document.getElementById("preview-wrap").hidden = true;
      return;
    }

    document.getElementById("preview-wrap").hidden = false;
    document.getElementById("preview-caption").textContent = `${entry.file.name} · MaxSea layer: ${entry.data.name}`;
    entry.data.tracks[0].segments[0].slice(0, 6).forEach((point, index) => {
      const row = document.createElement("tr");
      [String(index + 1), `${point.latitude.toFixed(6)}°`, `${point.longitude.toFixed(6)}°`, point.time || "—"].forEach((value) => {
        row.appendChild(element("td", "", value));
      });
      preview.appendChild(row);
    });
  }

  function render() {
    const ready = entries.filter((entry) => entry.data);
    document.getElementById("file-count").textContent = `${ready.length} / ${entries.length}`;
    document.getElementById("point-count").textContent = ready.reduce((sum, entry) => sum + entry.data.pointCount, 0).toLocaleString();
    document.getElementById("track-count").textContent = ready.reduce((sum, entry) => sum + entry.data.tracks.length, 0).toLocaleString();
    document.getElementById("skipped-count").textContent = ready.reduce((sum, entry) => sum + entry.data.skippedRecords, 0).toLocaleString();
    document.getElementById("result-title").textContent = ready.length === 1 ? "Your GPX file is ready." : `${ready.length} GPX files are ready.`;

    filesList.replaceChildren();
    entries.forEach((entry) => {
      const card = element("article", `file-result${entry.error ? " failed" : ""}`);
      const details = element("div", "file-details");
      details.appendChild(element("h3", "", entry.file.name));

      if (entry.data) {
        const summary = `${entry.data.pointCount.toLocaleString()} points · ${entry.data.tracks.length} tracks · ${segmentCount(entry.data)} segments`;
        details.appendChild(element("p", "", summary));
        details.appendChild(element("p", "time-range", timeRange(entry.data)));
        details.appendChild(element("p", "output-file", entry.outputName));
        const button = element("button", "button primary small", "Download GPX");
        button.type = "button";
        button.addEventListener("click", () => download(entry));
        card.appendChild(details);
        card.appendChild(button);
      } else {
        details.appendChild(element("p", "file-error", entry.error));
        card.appendChild(details);
      }
      filesList.appendChild(card);
    });

    renderPreview(ready[0]);
    result.hidden = false;
  }

  async function convertFiles(fileList) {
    const files = Array.from(fileList);
    if (!files.length) return;
    entries = [];
    setBusy(true);
    error.hidden = true;
    result.hidden = true;

    for (let index = 0; index < files.length; index += 1) {
      const file = files[index];
      workingText.textContent = `Converting ${index + 1} of ${files.length}: ${file.name}`;
      try {
        const data = PTF2GPX.parsePtf(await file.arrayBuffer());
        entries.push({
          file,
          data,
          gpx: PTF2GPX.toGpx(data),
          outputName: `${baseName(file.name)}.gpx`
        });
      } catch (exception) {
        entries.push({ file, error: exception.message || "The PTF file could not be converted." });
      }
    }

    render();
    setBusy(false);
    input.value = "";
  }

  function requestConversion(fileList) {
    const files = Array.from(fileList);
    if (!files.length || chooseButton.disabled) return;
    pendingFiles = files;
    disclaimerDialog.showModal();
  }

  function cancelPendingConversion() {
    pendingFiles = null;
    input.value = "";
    if (disclaimerDialog.open) disclaimerDialog.close();
  }

  acknowledgeDisclaimer.addEventListener("click", () => {
    const files = pendingFiles;
    pendingFiles = null;
    if (!files) return;
    disclaimerDialog.close();
    convertFiles(files);
  });
  cancelDisclaimer.addEventListener("click", cancelPendingConversion);
  disclaimerDialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    cancelPendingConversion();
  });

  chooseButton.addEventListener("click", () => input.click());
  input.addEventListener("change", () => requestConversion(input.files));

  ["dragenter", "dragover"].forEach((eventName) => {
    dropZone.addEventListener(eventName, (event) => {
      event.preventDefault();
      dropZone.classList.add("dragging");
    });
  });
  ["dragleave", "drop"].forEach((eventName) => {
    dropZone.addEventListener(eventName, (event) => {
      event.preventDefault();
      dropZone.classList.remove("dragging");
    });
  });
  dropZone.addEventListener("drop", (event) => requestConversion(event.dataTransfer.files));
})();
