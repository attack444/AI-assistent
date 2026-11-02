const button = document.getElementById("cta");
const status = document.getElementById("status");

button?.addEventListener("click", () => {
  if (status) status.textContent = "Отлично! Теперь откройте NeoBrain IDE и продолжите с агентом.";
});
