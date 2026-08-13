// Видео-слоты гайда: если задан data-youtube-id на .guide-video-slot — вставляем iframe.
(function () {
  document.querySelectorAll("[data-guide-video]").forEach((slot) => {
    const id = slot.getAttribute("data-youtube-id");
    if (!id) return;
    const iframe = document.createElement("iframe");
    iframe.src = `https://www.youtube.com/embed/${id}`;
    iframe.title = "Видео-гайд";
    iframe.allow =
      "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture";
    iframe.allowFullscreen = true;
    slot.innerHTML = "";
    slot.appendChild(iframe);
  });
})();
