// Глобальная система Toast-уведомлений
document.addEventListener('DOMContentLoaded', () => {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    document.body.appendChild(container);
  }
});

window.showToast = function(message, type = 'success') {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  
  const icon = type === 'success' ? '✅' : (type === 'error' ? '❌' : 'ℹ️');
  toast.innerHTML = `<span style="font-size:1.2rem">${icon}</span> <span></span>`;
  toast.querySelector("span:last-child").textContent = message;

  container.appendChild(toast);

  // Удаляем через 4 секунды
  setTimeout(() => {
    toast.classList.add('hiding');
    setTimeout(() => toast.remove(), 300);
  }, 4000);
};

// Flash-сообщение через перезагрузку страницы: сохраняем в sessionStorage,
// показываем тостом после загрузки. Используется вместо alert() перед reload.
window.nbFlash = function (message, type) {
  try { sessionStorage.setItem("nb_flash", JSON.stringify({ message: String(message), type: type || "success" })); } catch (e) {}
};
window.addEventListener("DOMContentLoaded", function () {
  try {
    var raw = sessionStorage.getItem("nb_flash");
    if (!raw) return;
    sessionStorage.removeItem("nb_flash");
    var d = JSON.parse(raw);
    if (d && d.message) window.showToast(d.message, d.type || "success");
  } catch (e) {}
});

// =========================================
// REVEAL ON SCROLL (Плавное появление)
// =========================================
document.addEventListener("DOMContentLoaded", () => {
  // Находим все элементы с классом .reveal
  const reveals = document.querySelectorAll(".reveal");
  if (!reveals.length) return;

  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target); // Отключаем наблюдение после появления
      }
    });
  }, {
    threshold: 0.1, // Срабатывает, когда видно 10% элемента
    rootMargin: "0px 0px -50px 0px" // Небольшой отступ снизу
  });

  reveals.forEach((el) => observer.observe(el));
});

// =========================================
// PREMIUM TOOLTIPS (Замена стандартных title)
// =========================================
document.addEventListener("DOMContentLoaded", () => {
  // Находим все элементы с title
  const elements = document.querySelectorAll("[title]:not(iframe)");
  
  elements.forEach(el => {
    const text = el.getAttribute("title");
    if (text && !el.hasAttribute("data-tooltip")) {
      el.setAttribute("data-tooltip", text);
      el.removeAttribute("title"); // Убираем стандартный тултип
    }
  });
});

// =========================================
// TOP LOADING BAR LOGIC
// =========================================
document.addEventListener("DOMContentLoaded", () => {
  // Создаем элемент полосы
  const bar = document.createElement("div");
  bar.id = "top-loading-bar";
  document.body.appendChild(bar);

  let timeout;
  
  // Слушаем клики по всем внутренним ссылкам
  document.body.addEventListener("click", (e) => {
    const link = e.target.closest("a");
    
    // Проверяем, что это внутренняя ссылка, не якорь и не target=_blank
    if (link && 
        link.hostname === window.location.hostname && 
        !link.hash && 
        link.target !== "_blank" &&
        !link.href.startsWith("mailto:") &&
        !link.href.startsWith("javascript:")) {
      
      bar.classList.add("loading");
      bar.style.width = "0%";
      
      // Имитируем прогресс
      let width = 0;
      const interval = setInterval(() => {
        width += Math.random() * 15;
        if (width > 90) width = 90;
        bar.style.width = width + "%";
      }, 100);

      // Очищаем таймер через 2 секунды (если страница не перезагрузилась)
      clearTimeout(timeout);
      timeout = setTimeout(() => {
        clearInterval(interval);
        bar.classList.remove("loading");
        bar.classList.add("done");
        bar.style.width = "0%";
      }, 2000);
    }
  });
});

// =========================================
// GLOBAL MODAL UX (Esc + Click Outside)
// =========================================
document.addEventListener("DOMContentLoaded", () => {
  
  // 1. Закрытие по клавише Esc
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" || e.key === "Esc") {
      // Ищем все открытые модалки (у которых нет атрибута hidden)
      document.querySelectorAll(".modal-overlay, .ide-modal-overlay").forEach(modal => {
        if (!modal.hasAttribute("hidden")) {
          modal.hidden = true;
        }
      });
    }
  });

  // 2. Закрытие по клику на фон (вне карточки)
  document.body.addEventListener("click", (e) => {
    // Проверяем, что кликнули именно по оверлею (фону), а не по контенту внутри
    if (e.target.classList.contains("modal-overlay") || e.target.classList.contains("ide-modal-overlay")) {
      e.target.hidden = true;
    }
  });
});

// =========================================
// ANIMATED NUMBER COUNTERS (KPI на Дашборде)
// =========================================
document.addEventListener("DOMContentLoaded", () => {
  // Находим все элементы с большими цифрами в KPI-карточках
  const counters = document.querySelectorAll(".kpi-card > div[style*='font-size:2rem'], .kpi-value");
  
  if (!counters.length) return;

  const animateCounter = (el) => {
    const target = parseInt(el.textContent.replace(/[^0-9]/g, ''), 10);
    if (isNaN(target) || target === 0) return;
    
    let current = 0;
    const increment = Math.ceil(target / 40); // За 40 шагов дойдем до цели
    const duration = 1200; // 1.2 секунды
    const stepTime = Math.floor(duration / 40);

    const timer = setInterval(() => {
      current += increment;
      if (current >= target) {
        el.textContent = target.toLocaleString('ru-RU');
        clearInterval(timer);
      } else {
        el.textContent = current.toLocaleString('ru-RU');
      }
    }, stepTime);
  };

  // Запускаем анимацию, когда карточка появляется на экране
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        animateCounter(entry.target);
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.5 });

  counters.forEach((counter) => observer.observe(counter));
});

// =========================================
// MEGA UI/UX JS PATCH
// =========================================
document.addEventListener("DOMContentLoaded", () => {

  // 1. Автозамена title на data-tooltip
  document.querySelectorAll("[title]:not(iframe)").forEach(el => {
    const text = el.getAttribute("title");
    if (text && !el.hasAttribute("data-tooltip")) {
      el.setAttribute("data-tooltip", text);
      el.removeAttribute("title");
    }
  });

  // 2-3. Top Loading Bar и Esc/click-outside уже навешены в блоке выше.
  // Здесь раньше создавался ВТОРОЙ #top-loading-bar (дубль id) и повторно
  // вешались те же обработчики — убрано, чтобы не было двух полос и двойных
  // срабатываний.

  // 4. Анимированные счетчики KPI
  const counters = document.querySelectorAll(".kpi-card > div[style*='font-size:2rem'], .kpi-value");
  const observer = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        const el = entry.target;
        const target = parseInt(el.textContent.replace(/[^0-9]/g, ''), 10);
        if (isNaN(target) || target === 0) return;
        let current = 0;
        const increment = Math.ceil(target / 40);
        const timer = setInterval(() => {
          current += increment;
          if (current >= target) { el.textContent = target.toLocaleString('ru-RU'); clearInterval(timer); }
          else { el.textContent = current.toLocaleString('ru-RU'); }
        }, 30);
        observer.unobserve(el);
      }
    });
  }, { threshold: 0.5 });
  counters.forEach(c => observer.observe(c));

  // 5. Reveal on Scroll
  const reveals = document.querySelectorAll(".reveal");
  if (reveals.length) {
    const revObserver = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          revObserver.unobserve(entry.target);
        }
      });
    }, { threshold: 0.1 });
    reveals.forEach(el => revObserver.observe(el));
  }
});

// =========================================
// MEGA PATCH 2: Micro-interactions JS
// =========================================
document.addEventListener("DOMContentLoaded", () => {

  // 1. Эффект Ripple для всех кнопок и ссылок с классом .btn
  const rippleElements = document.querySelectorAll("button, .btn, .btn-ghost, .agent-chip, .app-nav-item, .site-nav-item");
  
  rippleElements.forEach(el => {
    // .ripple форсит position:relative !important и transform — это ломает
    // абсолютно/фиксированно позиционированные элементы (крестик drawer'а,
    // кнопка «вниз» в чате уезжали за экран). Им ripple не нужен: они и так
    // являются containing block для волны.
    // Исключаем по классу ДО getComputedStyle: на момент выполнения стили
    // могут быть ещё не применены, и position окажется static.
    if (el.matches(".scroll-bottom-btn, .app-sidebar-close, .ide-drawer-close, .modal-close, .ide-modal-close")) return;
    const pos = getComputedStyle(el).position;
    if (pos === "absolute" || pos === "fixed") return;
    if (el.hasAttribute("data-no-ripple")) return;
    el.classList.add("ripple");
    el.addEventListener("click", function(e) {
      const rect = this.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      
      const wave = document.createElement("span");
      wave.className = "ripple-wave";
      wave.style.left = x + "px";
      wave.style.top = y + "px";
      
      // Размер волны зависит от размера кнопки
      const size = Math.max(rect.width, rect.height);
      wave.style.width = wave.style.height = size + "px";
      wave.style.marginLeft = wave.style.marginTop = -(size / 2) + "px";

      this.appendChild(wave);
      setTimeout(() => wave.remove(), 600);
    });
  });

  // 2. Плавная загрузка картинок (Blur-up)
  const images = document.querySelectorAll("img");
  images.forEach(img => {
    // Если картинка уже загружена из кэша
    if (img.complete) {
      img.classList.add("loaded");
    } else {
      img.classList.add("lazy-img");
      img.addEventListener("load", () => img.classList.add("loaded"));
      img.addEventListener("error", () => img.classList.add("loaded")); // Не застреваем в блюре при ошибке
    }
  });

  // 3. Обновлённый showToast с прогресс-баром.
  // Текст сообщения вставляем через textContent: ошибки API могут содержать
  // пользовательские имена файлов и не должны становиться HTML.
  window.showToast = function(message, type = 'success') {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    
    const icon = type === 'success' ? '✅' : (type === 'error' ? '❌' : 'ℹ️');
    toast.innerHTML = `
      <div style="display:flex; align-items:center; gap:12px; position:relative; z-index:2; width:100%">
        <span style="font-size:1.2rem">${icon}</span> 
        <span class="toast-text"></span>
      </div>
      <div class="toast-progress"></div>
    `;
    toast.querySelector(".toast-text").textContent = message;

    container.appendChild(toast);

    // Удаляем через 4 секунды (синхронизировано с CSS-анимацией)
    setTimeout(() => {
      toast.classList.add('hiding');
      setTimeout(() => toast.remove(), 300);
    }, 4000);
  };
});

// =========================================
// MEGA PATCH 3: Magic Glow & Form UX JS
// =========================================
document.addEventListener("DOMContentLoaded", () => {

  // 1. Магическое свечение за курсором
  document.addEventListener("mousemove", (e) => {
    document.body.style.setProperty("--mouse-x", e.clientX + "px");
    document.body.style.setProperty("--mouse-y", e.clientY + "px");
  });

  // 2. Добавляем глазик для паролей
  const passwordInputs = document.querySelectorAll("input[type='password']");
  passwordInputs.forEach(input => {
    // Создаем обертку для позиционирования
    if (!input.parentElement.classList.contains("password-wrapper")) {
      const wrapper = document.createElement("div");
      wrapper.className = "password-wrapper";
      input.parentNode.insertBefore(wrapper, input);
      wrapper.appendChild(input);

      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = "password-toggle";
      toggleBtn.innerHTML = "👁️"; // Иконка глаза
      toggleBtn.setAttribute("data-tooltip", "Показать пароль");
      wrapper.appendChild(toggleBtn);

      toggleBtn.addEventListener("click", () => {
        if (input.type === "password") {
          input.type = "text";
          toggleBtn.innerHTML = "🙈"; // Иконка обезьянки (скрыть)
          toggleBtn.setAttribute("data-tooltip", "Скрыть пароль");
        } else {
          input.type = "password";
          toggleBtn.innerHTML = "👁️";
          toggleBtn.setAttribute("data-tooltip", "Показать пароль");
        }
      });
    }
  });

  // 3. Тряска при ошибке валидации (Shake)
  const allInputs = document.querySelectorAll("input, textarea");
  allInputs.forEach(input => {
    input.addEventListener("invalid", () => {
      input.classList.add("input-error");
      setTimeout(() => input.classList.remove("input-error"), 400);
    });
  });
});
