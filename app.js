(() => {
      const STORAGE_KEY = 'saboora_whiteboard_v1';
      const FREE_PAGE_LIMIT = 5;

      const PALETTE_LIGHT = [
        '#0f172a', '#1d4ed8', '#0d9488', '#16a34a',
        '#dc2626', '#ea580c', '#7c3aed', '#64748b'
      ];
      const PALETTE_DARK = [
        '#f8fafc', '#fde047', '#67e8f9', '#86efac',
        '#fda4af', '#fdba74', '#c4b5fd', '#cbd5e1'
      ];
      const MATH_SYMBOLS = [
        '×', '÷', '±', '=', '≠', '≈',
        '<', '>', '≤', '≥', '°', '∞',
        '√', '²', '³', 'π', '∑', '∫',
        'Δ', 'θ', 'α', 'β', '∠', '⊥',
        '∥', '△', '→', '↔', '⇒', '∴'
      ];

      const I18N = {
        ar: {
          brand: 'سبّورتي', boardBg: 'الخلفية', templates: 'القوالب', schoolLogo: 'الشعار',
          timer: 'مؤقت', export: 'تصدير', share: 'مشاركة', plans: 'الخطط', newPage: 'صفحة',
          aboutBtn: 'عن الموقع',
          hintTitle: 'ابدأ الكتابة مباشرة ✨',
          hintSub: 'سبورة مجانية بدون إعلانات للمعلمين والدروس — ارسم بالماوس أو القلم أو الإصبع',
          loadSample: 'جرّب مثال درس رياضيات',
          shapesTitle: 'اختر شكلاً هندسياً', stickyColor: 'لون الملاحظة',
          chooseBoard: 'نوع وخلفية السبورة', mathSymbols: 'رموز سريعة للدروس',
          mathHint: 'اضغط لإدراج الرمز على السبورة', classTimer: 'مؤقت الحصة والنشاط',
          start: 'ابدأ', pause: 'إيقاف', reset: 'إعادة',
          saved: '✓ محفوظ محلياً'
        },
        en: {
          brand: 'Saboora', boardBg: 'Board', templates: 'Templates', schoolLogo: 'Logo',
          timer: 'Timer', export: 'Export', share: 'Share', plans: 'Plans', newPage: 'Page',
          aboutBtn: 'About',
          hintTitle: 'Start writing right away ✨',
          hintSub: 'A clean, ad-free whiteboard for teachers & lessons — draw with mouse, stylus, or touch',
          loadSample: 'Try a Math Lesson Demo',
          shapesTitle: 'Choose a shape', stickyColor: 'Sticky note color',
          chooseBoard: 'Board background', mathSymbols: 'Quick Math Symbols',
          mathHint: 'Click to insert onto the board', classTimer: 'Classroom Timer',
          start: 'Start', pause: 'Pause', reset: 'Reset',
          saved: '✓ Saved locally'
        }
      };

      // --- State ---
      let state = {
        lang: 'ar',
        title: 'درس جديد',
        plan: 'free', // 'free' | 'pro' | 'school'
        billing: 'monthly',
        schoolName: '',
        schoolColor: '#0d9488',
        pages: [{ id: uid(), name: 'صفحة 1', bg: 'white', objects: [] }],
        activePageIndex: 0,
        roomCode: 'SBR-' + Math.random().toString(36).slice(2, 7).toUpperCase()
      };

      // Runtime UI state
      let tool = 'pen';
      let currentShape = 'arrow';
      let color = '#0f172a';
      let lineWidth = 4.5;
      let lineDash = false;
      let shapeFill = false;
      let stickyColor = '#fef08a';
      let zoom = 1;
      let panX = 0;
      let panY = 0;
      let selectedId = null;
      let history = [];
      let redoStack = [];
      let isSpaceDown = false;
      let prevToolBeforeSpace = null;

      // Ruler state
      let rulerOpen = false;
      let rulerX = 180, rulerY = 200, rulerAngle = 0; // degrees

      // Drawing interaction state
      let isPointerDown = false;
      let activeStroke = null;
      let dragStartWorld = null;
      let dragOrigObj = null;
      let panStart = null;
      let resizeHandle = null;
      let lastErasedIds = new Set();
      let laserPoints = [];
      let laserRAF = null;

      // Timer state
      let timerTotal = 300;
      let timerRemaining = 300;
      let timerInterval = null;

      // DOM elements
      const boardCanvas = document.getElementById('boardCanvas');
      const overlayCanvas = document.getElementById('overlayCanvas');
      const ctx = boardCanvas.getContext('2d');
      const octx = overlayCanvas.getContext('2d');
      const canvasStage = document.getElementById('canvasStage');
      const emptyHint = document.getElementById('emptyHint');
      const inlineEditor = document.getElementById('inlineEditor');
      const selBar = document.getElementById('selBar');
      const rulerEl = document.getElementById('rulerOverlay');
      const toastEl = document.getElementById('toast');

      function uid() {
        return 'o_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      }
      function currentPage() { return state.pages[state.activePageIndex]; }
      function isDarkBg(bg) { return bg === 'dark' || bg === 'green'; }

      // Image cache
      const imgCache = new Map();
      function getImage(src) {
        if (imgCache.has(src)) return imgCache.get(src);
        const im = new Image();
        im.onload = () => render();
        im.src = src;
        imgCache.set(src, im);
        return im;
      }

      // --- Toast ---
      let toastTimer = null;
      function showToast(msg) {
        toastEl.textContent = msg;
        toastEl.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2300);
      }

      // --- Persistence ---
      function loadState() {
        try {
          const raw = localStorage.getItem(STORAGE_KEY);
          if (!raw) return;
          const parsed = JSON.parse(raw);
          if (parsed && Array.isArray(parsed.pages) && parsed.pages.length) {
            state = { ...state, ...parsed };
            if (state.activePageIndex >= state.pages.length) state.activePageIndex = 0;
          }
        } catch (_) {}
      }

      let saveTimer = null;
      function scheduleSave() {
        const st = document.getElementById('saveStatus');
        if (st) st.textContent = state.lang === 'ar' ? '… جارٍ الحفظ' : '… Saving';
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => {
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
            if (st) st.textContent = I18N[state.lang].saved;
          } catch (_) {
            if (st) st.textContent = state.lang === 'ar' ? '! الذاكرة ممتلئة' : '! Storage full';
          }
        }, 350);
      }

      // --- History (Undo/Redo per page) ---
      function pushHistory() {
        history.push(JSON.stringify(currentPage().objects));
        if (history.length > 60) history.shift();
        redoStack = [];
        updateUndoRedoUI();
      }
      function updateUndoRedoUI() {
        document.getElementById('undoBtn').disabled = history.length === 0;
        document.getElementById('redoBtn').disabled = redoStack.length === 0;
      }
      function undo() {
        if (!history.length) return;
        redoStack.push(JSON.stringify(currentPage().objects));
        currentPage().objects = JSON.parse(history.pop());
        selectedId = null;
        updateUndoRedoUI();
        scheduleSave();
        render();
      }
      function redo() {
        if (!redoStack.length) return;
        history.push(JSON.stringify(currentPage().objects));
        currentPage().objects = JSON.parse(redoStack.pop());
        selectedId = null;
        updateUndoRedoUI();
        scheduleSave();
        render();
      }

      // --- Coordinate Helpers ---
      function resizeCanvases() {
        const rect = canvasStage.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        for (const c of [boardCanvas, overlayCanvas]) {
          c.width = Math.max(1, Math.round(rect.width * dpr));
          c.height = Math.max(1, Math.round(rect.height * dpr));
          c.style.width = rect.width + 'px';
          c.style.height = rect.height + 'px';
          c.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
        }
        render();
      }
      function screenToWorld(sx, sy) {
        return { x: (sx - panX) / zoom, y: (sy - panY) / zoom };
      }
      function worldToScreen(wx, wy) {
        return { x: wx * zoom + panX, y: wy * zoom + panY };
      }
      function getPointerScreen(e) {
        const rect = boardCanvas.getBoundingClientRect();
        return { x: e.clientX - rect.left, y: e.clientY - rect.top };
      }

      // Snap screen point to ruler's top edge if near it
      function snapToRuler(sx, sy) {
        if (!rulerOpen) return { x: sx, y: sy };
        const rect = rulerEl.getBoundingClientRect();
        const stageRect = canvasStage.getBoundingClientRect();
        const cx = rect.left + rect.width / 2 - stageRect.left;
        const cy = rect.top + rect.height / 2 - stageRect.top;
        const rad = rulerAngle * Math.PI / 180;
        const dx = sx - cx, dy = sy - cy;
        const localX = dx * Math.cos(-rad) - dy * Math.sin(-rad);
        const localY = dx * Math.sin(-rad) + dy * Math.cos(-rad);
        const halfW = rulerEl.offsetWidth / 2;
        const halfH = rulerEl.offsetHeight / 2;
        if (Math.abs(localX) <= halfW + 14 && Math.abs(localY - (-halfH)) <= 18) {
          const snappedLocalY = -halfH - 1;
          return {
            x: cx + localX * Math.cos(rad) - snappedLocalY * Math.sin(rad),
            y: cy + localX * Math.sin(rad) + snappedLocalY * Math.cos(rad),
            snapped: true
          };
        }
        return { x: sx, y: sy };
      }

      // --- Background Drawing ---
      function drawBackground(targetCtx, w, h, bg) {
        if (bg === 'dark') {
          targetCtx.fillStyle = '#18212f';
          targetCtx.fillRect(0, 0, w, h);
        } else if (bg === 'green') {
          const grad = targetCtx.createLinearGradient(0, 0, 0, h);
          grad.addColorStop(0, '#1e503d');
          grad.addColorStop(1, '#163f30');
          targetCtx.fillStyle = grad;
          targetCtx.fillRect(0, 0, w, h);
        } else if (bg === 'cream' || bg === 'arabic') {
          targetCtx.fillStyle = '#faf6ee';
          targetCtx.fillRect(0, 0, w, h);
        } else {
          targetCtx.fillStyle = '#ffffff';
          targetCtx.fillRect(0, 0, w, h);
        }

        const step = 32 * zoom;
        if (step < 8) return;
        const offX = ((panX % step) + step) % step;
        const offY = ((panY % step) + step) % step;

        targetCtx.save();
        if (bg === 'grid') {
          targetCtx.strokeStyle = 'rgba(148, 163, 184, 0.34)';
          targetCtx.lineWidth = 1;
          targetCtx.beginPath();
          for (let x = offX; x < w; x += step) {
            targetCtx.moveTo(x, 0); targetCtx.lineTo(x, h);
          }
          for (let y = offY; y < h; y += step) {
            targetCtx.moveTo(0, y); targetCtx.lineTo(w, y);
          }
          targetCtx.stroke();
          // Major grid lines every 4 squares
          const big = step * 4;
          const bX = ((panX % big) + big) % big;
          const bY = ((panY % big) + big) % big;
          targetCtx.strokeStyle = 'rgba(100, 116, 139, 0.25)';
          targetCtx.beginPath();
          for (let x = bX; x < w; x += big) { targetCtx.moveTo(x, 0); targetCtx.lineTo(x, h); }
          for (let y = bY; y < h; y += big) { targetCtx.moveTo(0, y); targetCtx.lineTo(w, y); }
          targetCtx.stroke();
        } else if (bg === 'dots') {
          targetCtx.fillStyle = 'rgba(100, 116, 139, 0.42)';
          const r = Math.max(1, 1.35 * zoom);
          for (let x = offX; x < w; x += step) {
            for (let y = offY; y < h; y += step) {
              targetCtx.beginPath();
              targetCtx.arc(x, y, r, 0, Math.PI * 2);
              targetCtx.fill();
            }
          }
        } else if (bg === 'lined') {
          const lineStep = 42 * zoom;
          const ly0 = ((panY % lineStep) + lineStep) % lineStep;
          targetCtx.strokeStyle = 'rgba(148, 163, 184, 0.42)';
          targetCtx.lineWidth = 1;
          targetCtx.beginPath();
          for (let y = ly0; y < h; y += lineStep) {
            targetCtx.moveTo(0, y); targetCtx.lineTo(w, y);
          }
          targetCtx.stroke();
          // Subtle right margin line for Arabic writing
          const marginX = w - 64;
          targetCtx.strokeStyle = 'rgba(244, 63, 94, 0.25)';
          targetCtx.beginPath();
          targetCtx.moveTo(marginX, 0); targetCtx.lineTo(marginX, h);
          targetCtx.stroke();
        } else if (bg === 'arabic') {
          const rowStep = 56 * zoom;
          const y0 = ((panY % rowStep) + rowStep) % rowStep;
          targetCtx.lineWidth = 1;
          for (let y = y0; y < h; y += rowStep) {
            targetCtx.strokeStyle = 'rgba(59, 130, 246, 0.35)';
            targetCtx.beginPath(); targetCtx.moveTo(0, y); targetCtx.lineTo(w, y); targetCtx.stroke();
            targetCtx.strokeStyle = 'rgba(239, 68, 68, 0.32)';
            targetCtx.beginPath(); targetCtx.moveTo(0, y + 22 * zoom); targetCtx.lineTo(w, y + 22 * zoom); targetCtx.stroke();
          }
        }
        targetCtx.restore();
      }

      // --- Object Rendering ---
      function drawStroke(targetCtx, obj, dark) {
        const pts = obj.points;
        if (!pts || pts.length === 0) return;
        targetCtx.save();
        targetCtx.strokeStyle = obj.color;
        targetCtx.fillStyle = obj.color;
        targetCtx.lineJoin = 'round';
        if (obj.kind === 'highlighter') {
          targetCtx.globalAlpha = dark ? 0.42 : 0.32;
          targetCtx.lineCap = 'square';
          targetCtx.lineWidth = Math.max(14, obj.width * 3.4);
          if (!dark) targetCtx.globalCompositeOperation = 'multiply';
        } else {
          targetCtx.globalAlpha = obj.opacity || 1;
          targetCtx.lineCap = 'round';
          targetCtx.lineWidth = obj.width;
        }

        if (pts.length === 1) {
          targetCtx.beginPath();
          targetCtx.arc(pts[0].x, pts[0].y, targetCtx.lineWidth / 2, 0, Math.PI * 2);
          targetCtx.fill();
        } else if (pts.length === 2) {
          targetCtx.beginPath();
          targetCtx.moveTo(pts[0].x, pts[0].y);
          targetCtx.lineTo(pts[1].x, pts[1].y);
          targetCtx.stroke();
        } else {
          targetCtx.beginPath();
          targetCtx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length - 1; i++) {
            const mx = (pts[i].x + pts[i + 1].x) / 2;
            const my = (pts[i].y + pts[i + 1].y) / 2;
            targetCtx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
          }
          const last = pts[pts.length - 1];
          targetCtx.lineTo(last.x, last.y);
          targetCtx.stroke();
        }
        targetCtx.restore();
      }

      function drawArrowHead(targetCtx, x1, y1, x2, y2, size) {
        const ang = Math.atan2(y2 - y1, x2 - x1);
        targetCtx.beginPath();
        targetCtx.moveTo(x2, y2);
        targetCtx.lineTo(x2 - size * Math.cos(ang - Math.PI / 6), y2 - size * Math.sin(ang - Math.PI / 6));
        targetCtx.moveTo(x2, y2);
        targetCtx.lineTo(x2 - size * Math.cos(ang + Math.PI / 6), y2 - size * Math.sin(ang + Math.PI / 6));
        targetCtx.stroke();
      }

      function drawShape(targetCtx, obj) {
        const { x1, y1, x2, y2, shape, color, width, dash, fill } = obj;
        const left = Math.min(x1, x2), top = Math.min(y1, y2);
        const w = Math.abs(x2 - x1), h = Math.abs(y2 - y1);
        targetCtx.save();
        targetCtx.strokeStyle = color;
        targetCtx.lineWidth = width;
        targetCtx.lineCap = 'round';
        targetCtx.lineJoin = 'round';
        if (dash) targetCtx.setLineDash([width * 2.4, width * 2]);

        const fillAndStroke = () => {
          if (fill) {
            targetCtx.save();
            targetCtx.globalAlpha = 0.16;
            targetCtx.fillStyle = color;
            targetCtx.fill();
            targetCtx.restore();
          }
          targetCtx.stroke();
        };

        if (shape === 'line') {
          targetCtx.beginPath(); targetCtx.moveTo(x1, y1); targetCtx.lineTo(x2, y2); targetCtx.stroke();
        } else if (shape === 'arrow' || shape === 'darrow') {
          targetCtx.beginPath(); targetCtx.moveTo(x1, y1); targetCtx.lineTo(x2, y2); targetCtx.stroke();
          targetCtx.setLineDash([]);
          const headSize = Math.max(11, width * 3.5);
          drawArrowHead(targetCtx, x1, y1, x2, y2, headSize);
          if (shape === 'darrow') drawArrowHead(targetCtx, x2, y2, x1, y1, headSize);
        } else if (shape === 'rect') {
          targetCtx.beginPath(); targetCtx.rect(left, top, w, h); fillAndStroke();
        } else if (shape === 'rrect') {
          const r = Math.min(18, w / 4, h / 4);
          targetCtx.beginPath();
          if (targetCtx.roundRect) targetCtx.roundRect(left, top, w, h, r);
          else targetCtx.rect(left, top, w, h);
          fillAndStroke();
        } else if (shape === 'ellipse') {
          targetCtx.beginPath();
          targetCtx.ellipse(left + w / 2, top + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
          fillAndStroke();
        } else if (shape === 'triangle') {
          targetCtx.beginPath();
          targetCtx.moveTo(left + w / 2, top);
          targetCtx.lineTo(left + w, top + h);
          targetCtx.lineTo(left, top + h);
          targetCtx.closePath();
          fillAndStroke();
        } else if (shape === 'rtriangle') {
          targetCtx.beginPath();
          targetCtx.moveTo(left, top);
          targetCtx.lineTo(left, top + h);
          targetCtx.lineTo(left + w, top + h);
          targetCtx.closePath();
          fillAndStroke();
          // Little right-angle symbol
          const sq = Math.min(16, w * 0.2, h * 0.2);
          if (sq > 5) {
            targetCtx.setLineDash([]);
            targetCtx.beginPath();
            targetCtx.moveTo(left, top + h - sq);
            targetCtx.lineTo(left + sq, top + h - sq);
            targetCtx.lineTo(left + sq, top + h);
            targetCtx.stroke();
          }
        } else if (shape === 'diamond') {
          targetCtx.beginPath();
          targetCtx.moveTo(left + w / 2, top);
          targetCtx.lineTo(left + w, top + h / 2);
          targetCtx.lineTo(left + w / 2, top + h);
          targetCtx.lineTo(left, top + h / 2);
          targetCtx.closePath();
          fillAndStroke();
        } else if (shape === 'parallelogram') {
          const sk = w * 0.22;
          targetCtx.beginPath();
          targetCtx.moveTo(left + sk, top);
          targetCtx.lineTo(left + w, top);
          targetCtx.lineTo(left + w - sk, top + h);
          targetCtx.lineTo(left, top + h);
          targetCtx.closePath();
          fillAndStroke();
        } else if (shape === 'star') {
          const cx = left + w / 2, cy = top + h / 2;
          const rx = w / 2, ry = h / 2;
          targetCtx.beginPath();
          for (let i = 0; i < 10; i++) {
            const ang = -Math.PI / 2 + i * Math.PI / 5;
            const k = i % 2 === 0 ? 1 : 0.44;
            const px = cx + Math.cos(ang) * rx * k;
            const py = cy + Math.sin(ang) * ry * k;
            if (i === 0) targetCtx.moveTo(px, py); else targetCtx.lineTo(px, py);
          }
          targetCtx.closePath();
          fillAndStroke();
        } else if (shape === 'axes') {
          const cx = left + w / 2, cy = top + h / 2;
          const head = Math.max(9, width * 2.8);
          targetCtx.beginPath();
          // Axes lines
          targetCtx.moveTo(left, cy); targetCtx.lineTo(left + w, cy);
          targetCtx.moveTo(cx, top + h); targetCtx.lineTo(cx, top);
          targetCtx.stroke();
          targetCtx.setLineDash([]);
          drawArrowHead(targetCtx, left, cy, left + w, cy, head);
          drawArrowHead(targetCtx, cx, top + h, cx, top, head);
          // Subtle tick marks
          const tick = 4;
          targetCtx.lineWidth = Math.max(1, width * 0.6);
          const stepX = Math.max(20, w / 8);
          const stepY = Math.max(20, h / 8);
          targetCtx.beginPath();
          for (let dx = stepX; dx < w / 2 - head; dx += stepX) {
            targetCtx.moveTo(cx + dx, cy - tick); targetCtx.lineTo(cx + dx, cy + tick);
            targetCtx.moveTo(cx - dx, cy - tick); targetCtx.lineTo(cx - dx, cy + tick);
          }
          for (let dy = stepY; dy < h / 2 - head; dy += stepY) {
            targetCtx.moveTo(cx - tick, cy + dy); targetCtx.lineTo(cx + tick, cy + dy);
            targetCtx.moveTo(cx - tick, cy - dy); targetCtx.lineTo(cx + tick, cy - dy);
          }
          targetCtx.stroke();
          // Axis labels
          targetCtx.fillStyle = color;
          targetCtx.font = `700 ${Math.max(13, width * 3.5)}px "Segoe UI", Tahoma, sans-serif`;
          targetCtx.fillText(state.lang === 'ar' ? 'س' : 'x', left + w - 4, cy + 18);
          targetCtx.fillText(state.lang === 'ar' ? 'ص' : 'y', cx + 10, top + 12);
        }
        targetCtx.restore();
      }

      function wrapLines(targetCtx, text, maxW) {
        const out = [];
        for (const para of String(text || '').split('\n')) {
          if (!maxW) { out.push(para); continue; }
          const words = para.split(' ');
          let line = '';
          for (const w of words) {
            const test = line ? line + ' ' + w : w;
            if (targetCtx.measureText(test).width > maxW && line) {
              out.push(line);
              line = w;
            } else {
              line = test;
            }
          }
          out.push(line);
        }
        return out;
      }

      function hasArabic(str) { return /[\u0600-\u06FF]/.test(str); }

      function drawTextObj(targetCtx, obj) {
        targetCtx.save();
        const fs = obj.fontSize || 24;
        targetCtx.font = `700 ${fs}px "Segoe UI", "Noto Sans Arabic", Tahoma, sans-serif`;
        targetCtx.fillStyle = obj.color;
        targetCtx.textBaseline = 'top';
        const lines = String(obj.text || '').split('\n');
        const rtl = hasArabic(obj.text);
        targetCtx.direction = rtl ? 'rtl' : 'ltr';
        targetCtx.textAlign = rtl ? 'right' : 'left';
        const maxW = getTextWidth(targetCtx, obj);
        const ax = rtl ? obj.x + maxW : obj.x;
        lines.forEach((ln, i) => targetCtx.fillText(ln, ax, obj.y + i * fs * 1.38));
        targetCtx.restore();
      }

      function getTextWidth(targetCtx, obj) {
        const fs = obj.fontSize || 24;
        targetCtx.save();
        targetCtx.font = `700 ${fs}px "Segoe UI", "Noto Sans Arabic", Tahoma, sans-serif`;
        let mw = 24;
        for (const ln of String(obj.text || '').split('\n')) {
          mw = Math.max(mw, targetCtx.measureText(ln).width);
        }
        targetCtx.restore();
        return mw;
      }

      function drawSticky(targetCtx, obj) {
        const { x, y, w, h, bg, text } = obj;
        targetCtx.save();
        targetCtx.shadowColor = 'rgba(15, 23, 42, 0.16)';
        targetCtx.shadowBlur = 14;
        targetCtx.shadowOffsetY = 6;
        targetCtx.fillStyle = bg || '#fef08a';
        targetCtx.beginPath();
        if (targetCtx.roundRect) targetCtx.roundRect(x, y, w, h, 8);
        else targetCtx.rect(x, y, w, h);
        targetCtx.fill();
        targetCtx.shadowColor = 'transparent';
        targetCtx.strokeStyle = 'rgba(15, 23, 42, 0.08)';
        targetCtx.lineWidth = 1;
        targetCtx.stroke();

        // Subtle top tape accent
        targetCtx.fillStyle = 'rgba(255,255,255,0.45)';
        targetCtx.fillRect(x + w * 0.34, y - 5, w * 0.32, 10);

        const pad = 14;
        const fs = Math.max(14, Math.min(20, Math.round(w / 11)));
        targetCtx.fillStyle = '#1e293b';
        targetCtx.font = `600 ${fs}px "Segoe UI", "Noto Sans Arabic", Tahoma, sans-serif`;
        targetCtx.textBaseline = 'top';
        const rtl = hasArabic(text || (state.lang === 'ar' ? 'ا' : 'A'));
        targetCtx.direction = rtl ? 'rtl' : 'ltr';
        targetCtx.textAlign = rtl ? 'right' : 'left';
        const lines = wrapLines(targetCtx, text || (state.lang === 'ar' ? 'ملاحظة جديدة...' : 'Note...'), w - pad * 2);
        const ax = rtl ? x + w - pad : x + pad;
        lines.slice(0, Math.floor((h - pad * 2) / (fs * 1.4))).forEach((ln, i) => {
          targetCtx.fillText(ln, ax, y + pad + i * fs * 1.4);
        });
        targetCtx.restore();
      }

      function drawImageObj(targetCtx, obj) {
        const im = getImage(obj.src);
        if (!im.complete || !im.naturalWidth) return;
        targetCtx.save();
        targetCtx.drawImage(im, obj.x, obj.y, obj.w, obj.h);
        targetCtx.restore();
      }

      function getBounds(obj) {
        if (obj.kind === 'pen' || obj.kind === 'highlighter') {
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
          for (const p of obj.points) {
            if (p.x < minX) minX = p.x; if (p.y < minY) minY = p.y;
            if (p.x > maxX) maxX = p.x; if (p.y > maxY) maxY = p.y;
          }
          const pad = obj.kind === 'highlighter' ? Math.max(8, obj.width * 1.7) : Math.max(5, obj.width);
          return { x: minX - pad, y: minY - pad, w: (maxX - minX) + pad * 2, h: (maxY - minY) + pad * 2 };
        }
        if (obj.kind === 'shape') {
          const x = Math.min(obj.x1, obj.x2), y = Math.min(obj.y1, obj.y2);
          return { x: x - 6, y: y - 6, w: Math.abs(obj.x2 - obj.x1) + 12, h: Math.abs(obj.y2 - obj.y1) + 12 };
        }
        if (obj.kind === 'text') {
          const w = getTextWidth(ctx, obj);
          const fs = obj.fontSize || 24;
          const lines = String(obj.text || '').split('\n').length;
          return { x: obj.x - 4, y: obj.y - 4, w: w + 8, h: lines * fs * 1.38 + 8 };
        }
        if (obj.kind === 'sticky' || obj.kind === 'image') {
          return { x: obj.x, y: obj.y, w: obj.w, h: obj.h };
        }
        return { x: 0, y: 0, w: 0, h: 0 };
      }

      function hitTest(obj, wx, wy) {
        const b = getBounds(obj);
        if (wx < b.x - 6 || wx > b.x + b.w + 6 || wy < b.y - 6 || wy > b.y + b.h + 6) return false;
        if (obj.kind === 'pen' || obj.kind === 'highlighter') {
          const tol = obj.kind === 'highlighter' ? Math.max(14, obj.width * 2) : Math.max(10, obj.width + 6);
          for (let i = 0; i < obj.points.length; i++) {
            const p = obj.points[i];
            if (Math.hypot(p.x - wx, p.y - wy) <= tol) return true;
          }
          return false;
        }
        return true;
      }

      // --- Render Scene ---
      function render() {
        const rect = boardCanvas.getBoundingClientRect();
        const w = rect.width, h = rect.height;
        const page = currentPage();
        const dark = isDarkBg(page.bg);

        drawBackground(ctx, w, h, page.bg);

        ctx.save();
        ctx.translate(panX, panY);
        ctx.scale(zoom, zoom);

        // Pass 1: Highlighter strokes first so pen writing stays crisp on top
        for (const obj of page.objects) {
          if (obj.kind === 'highlighter') drawStroke(ctx, obj, dark);
        }
        if (activeStroke && activeStroke.kind === 'highlighter') drawStroke(ctx, activeStroke, dark);

        // Pass 2: All other objects in z-order
        for (const obj of page.objects) {
          if (obj.kind === 'highlighter') continue;
          if (obj.kind === 'pen') drawStroke(ctx, obj, dark);
          else if (obj.kind === 'shape') drawShape(ctx, obj);
          else if (obj.kind === 'text') drawTextObj(ctx, obj);
          else if (obj.kind === 'sticky') drawSticky(ctx, obj);
          else if (obj.kind === 'image') drawImageObj(ctx, obj);
        }
        if (activeStroke && activeStroke.kind !== 'highlighter') {
          if (activeStroke.kind === 'pen') drawStroke(ctx, activeStroke, dark);
          else if (activeStroke.kind === 'shape') drawShape(ctx, activeStroke);
        }

        // Selection box
        const selObj = selectedId ? page.objects.find(o => o.id === selectedId) : null;
        if (selObj) {
          const b = getBounds(selObj);
          ctx.save();
          ctx.strokeStyle = '#0ea5e9';
          ctx.lineWidth = 1.6 / zoom;
          ctx.setLineDash([6 / zoom, 4 / zoom]);
          ctx.strokeRect(b.x, b.y, b.w, b.h);
          ctx.setLineDash([]);
          if (selObj.kind === 'sticky' || selObj.kind === 'image' || selObj.kind === 'shape') {
            const hs = 8 / zoom;
            ctx.fillStyle = '#ffffff';
            ctx.strokeStyle = '#0ea5e9';
            ctx.fillRect(b.x + b.w - hs / 2, b.y + b.h - hs / 2, hs, hs);
            ctx.strokeRect(b.x + b.w - hs / 2, b.y + b.h - hs / 2, hs, hs);
          }
          ctx.restore();
          updateSelBar(b, selObj);
        } else {
          selBar.classList.remove('open');
        }
        ctx.restore();

        // Optional School / Center Brand Badge (Schools plan)
        if (state.plan === 'school' && state.schoolName && state.schoolName.trim()) {
          ctx.save();
          const label = state.schoolName.trim();
          ctx.font = '800 13px "Cairo", "Segoe UI", Tahoma, sans-serif';
          const tw = ctx.measureText(label).width;
          const bw = tw + 30;
          const bh = 28;
          const bx = 18;
          const by = 64;
          ctx.fillStyle = dark ? 'rgba(15, 23, 42, 0.72)' : 'rgba(255, 255, 255, 0.9)';
          ctx.strokeStyle = state.schoolColor || '#0d9488';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(bx, by, bw, bh, 999);
          else ctx.rect(bx, by, bw, bh);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = state.schoolColor || '#0d9488';
          ctx.beginPath();
          ctx.arc(bx + 12, by + bh / 2, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = dark ? '#f8fafc' : '#0f172a';
          ctx.textBaseline = 'middle';
          ctx.textAlign = 'left';
          ctx.direction = hasArabic(label) ? 'rtl' : 'ltr';
          ctx.fillText(label, bx + 22, by + bh / 2 + 0.5);
          ctx.restore();
        }

        // Empty state hint toggle
        const isEmpty = page.objects.length === 0 && !activeStroke;
        emptyHint.classList.toggle('hidden', !isEmpty);
        emptyHint.classList.toggle('dark-board', dark);

        // Update zoom & page UI
        document.getElementById('zoomResetBtn').textContent = Math.round(zoom * 100) + '%';
        document.getElementById('pageIndicator').textContent = `${state.activePageIndex + 1} / ${state.pages.length}`;
        document.getElementById('prevPageBtn').disabled = state.activePageIndex === 0;
        document.getElementById('nextPageBtn').disabled = state.activePageIndex >= state.pages.length - 1;
      }

      function updateSelBar(b, selObj) {
        const sTop = worldToScreen(b.x + b.w / 2, b.y);
        const stageW = canvasStage.clientWidth;
        selBar.classList.add('open');
        const barW = selBar.offsetWidth || 140;
        let left = sTop.x - barW / 2;
        left = Math.max(12, Math.min(stageW - barW - 12, left));
        let top = sTop.y - 44;
        if (top < 62) top = worldToScreen(b.x, b.y + b.h).y + 10;
        selBar.style.left = left + 'px';
        selBar.style.top = top + 'px';
        document.getElementById('selEditBtn').style.display = (selObj.kind === 'text' || selObj.kind === 'sticky') ? 'inline-flex' : 'none';
      }

      // --- Laser Pointer Animation ---
      function renderLaser() {
        const w = overlayCanvas.clientWidth, h = overlayCanvas.clientHeight;
        octx.clearRect(0, 0, w, h);
        const now = performance.now();
        laserPoints = laserPoints.filter(p => now - p.t < 1100);
        if (laserPoints.length > 1) {
          octx.save();
          octx.lineCap = 'round';
          octx.lineJoin = 'round';
          for (let i = 1; i < laserPoints.length; i++) {
            const p0 = laserPoints[i - 1], p1 = laserPoints[i];
            if (p1.break) continue;
            const age = (now - p1.t) / 1100;
            const alpha = Math.max(0, 1 - age);
            octx.strokeStyle = `rgba(239, 68, 68, ${alpha * 0.45})`;
            octx.lineWidth = (1 - age) * 14 + 2;
            octx.beginPath(); octx.moveTo(p0.x, p0.y); octx.lineTo(p1.x, p1.y); octx.stroke();

            octx.strokeStyle = `rgba(255, 255, 255, ${alpha * 0.9})`;
            octx.lineWidth = (1 - age) * 4 + 1;
            octx.beginPath(); octx.moveTo(p0.x, p0.y); octx.lineTo(p1.x, p1.y); octx.stroke();
          }
          const head = laserPoints[laserPoints.length - 1];
          octx.fillStyle = '#ef4444';
          octx.beginPath(); octx.arc(head.x, head.y, 6, 0, Math.PI * 2); octx.fill();
          octx.fillStyle = '#ffffff';
          octx.beginPath(); octx.arc(head.x, head.y, 2.5, 0, Math.PI * 2); octx.fill();
          octx.restore();
        }
        if (laserPoints.length > 0) {
          laserRAF = requestAnimationFrame(renderLaser);
        } else {
          laserRAF = null;
        }
      }

      // --- Cursor Helper ---
      function updateCursor() {
        const cursors = {
          select: 'default', pan: 'grab', pen: 'crosshair', highlighter: 'crosshair',
          eraser: 'cell', laser: 'none', shape: 'crosshair', text: 'text', sticky: 'copy'
        };
        boardCanvas.style.cursor = cursors[tool] || 'crosshair';
      }

      // --- Tool Selection ---
      function setTool(newTool) {
        commitInlineEditor();
        tool = newTool;
        if (newTool !== 'select') selectedId = null;
        document.querySelectorAll('.tool-dock .tool-btn[data-tool]').forEach(btn => {
          btn.classList.toggle('active', btn.dataset.tool === newTool);
        });
        const isShape = newTool === 'shape';
        document.getElementById('shapeOptsSep').style.display = isShape ? 'block' : 'none';
        document.getElementById('dashToggleBtn').style.display = isShape ? 'inline-flex' : 'none';
        document.getElementById('fillToggleBtn').style.display = isShape ? 'inline-flex' : 'none';
        updateCursor();
        render();
      }

      // --- Inline Editor for Text & Sticky Notes ---
      let editingTarget = null;
      function openInlineEditor(worldX, worldY, existingObj = null, isSticky = false) {
        commitInlineEditor();
        const scr = worldToScreen(worldX, worldY);
        editingTarget = { worldX, worldY, existingObj, isSticky };
        inlineEditor.style.display = 'block';
        inlineEditor.style.left = Math.max(12, Math.min(canvasStage.clientWidth - 200, scr.x)) + 'px';
        inlineEditor.style.top = Math.max(60, Math.min(canvasStage.clientHeight - 100, scr.y)) + 'px';
        if (isSticky) {
          inlineEditor.style.width = ((existingObj ? existingObj.w : 185) * zoom) + 'px';
          inlineEditor.style.height = ((existingObj ? existingObj.h : 150) * zoom) + 'px';
          inlineEditor.style.background = existingObj ? existingObj.bg : stickyColor;
          inlineEditor.style.color = '#1e293b';
          inlineEditor.style.fontSize = Math.max(14, 17 * zoom) + 'px';
          inlineEditor.placeholder = state.lang === 'ar' ? 'اكتب ملاحظتك هنا…' : 'Write note…';
        } else {
          inlineEditor.style.width = '200px';
          inlineEditor.style.height = 'auto';
          inlineEditor.style.background = isDarkBg(currentPage().bg) ? 'rgba(15,23,42,0.92)' : 'rgba(255,255,255,0.95)';
          inlineEditor.style.color = existingObj ? existingObj.color : color;
          inlineEditor.style.fontSize = Math.max(16, (existingObj ? existingObj.fontSize : Math.max(20, lineWidth * 4.8)) * zoom) + 'px';
          inlineEditor.placeholder = state.lang === 'ar' ? 'اكتب النص هنا…' : 'Type text…';
        }
        inlineEditor.value = existingObj ? existingObj.text : '';
        setTimeout(() => { inlineEditor.focus(); inlineEditor.select(); }, 10);
      }

      function commitInlineEditor() {
        if (!editingTarget) return;
        const val = inlineEditor.value.trim();
        const { worldX, worldY, existingObj, isSticky } = editingTarget;
        editingTarget = null;
        inlineEditor.style.display = 'none';
        if (existingObj) {
          if (val !== existingObj.text) {
            pushHistory();
            existingObj.text = val || (isSticky ? '' : existingObj.text);
            scheduleSave();
          }
        } else if (val || isSticky) {
          pushHistory();
          if (isSticky) {
            currentPage().objects.push({
              id: uid(), kind: 'sticky', x: worldX, y: worldY,
              w: 190, h: 155, bg: stickyColor, text: val || ''
            });
          } else {
            currentPage().objects.push({
              id: uid(), kind: 'text', x: worldX, y: worldY,
              text: val, color, fontSize: Math.max(20, Math.round(lineWidth * 4.8))
            });
          }
          scheduleSave();
        }
        render();
      }
      inlineEditor.addEventListener('blur', () => setTimeout(commitInlineEditor, 80));
      inlineEditor.addEventListener('keydown', e => {
        if (e.key === 'Escape') { editingTarget = null; inlineEditor.style.display = 'none'; }
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) commitInlineEditor();
      });

      // --- Canvas Pointer Events ---
      boardCanvas.addEventListener('pointerdown', e => {
        closePopovers();
        if (editingTarget) { commitInlineEditor(); return; }
        boardCanvas.setPointerCapture(e.pointerId);
        const scr = getPointerScreen(e);
        const snapped = (tool === 'pen' || tool === 'highlighter') ? snapToRuler(scr.x, scr.y) : scr;
        const w = screenToWorld(snapped.x, snapped.y);
        isPointerDown = true;

        if (tool === 'pan') {
          panStart = { x: e.clientX, y: e.clientY, px: panX, py: panY };
          boardCanvas.style.cursor = 'grabbing';
          return;
        }
        if (tool === 'laser') {
          laserPoints.push({ x: scr.x, y: scr.y, t: performance.now(), break: true });
          if (!laserRAF) laserRAF = requestAnimationFrame(renderLaser);
          return;
        }
        if (tool === 'text') {
          openInlineEditor(w.x, w.y, null, false);
          isPointerDown = false;
          return;
        }
        if (tool === 'sticky') {
          openInlineEditor(w.x - 95, w.y - 40, null, true);
          isPointerDown = false;
          return;
        }
        if (tool === 'eraser') {
          lastErasedIds.clear();
          eraseAt(w.x, w.y);
          return;
        }
        if (tool === 'select') {
          // Check resize handle on currently selected object first
          const sel = selectedId ? currentPage().objects.find(o => o.id === selectedId) : null;
          if (sel && (sel.kind === 'sticky' || sel.kind === 'image' || sel.kind === 'shape')) {
            const b = getBounds(sel);
            if (Math.hypot(w.x - (b.x + b.w), w.y - (b.y + b.h)) <= 16 / zoom) {
              pushHistory();
              resizeHandle = { obj: sel };
              dragStartWorld = w;
              dragOrigObj = JSON.parse(JSON.stringify(sel));
              return;
            }
          }
          // Hit test from top to bottom
          const objs = currentPage().objects;
          let found = null;
          for (let i = objs.length - 1; i >= 0; i--) {
            if (hitTest(objs[i], w.x, w.y)) { found = objs[i]; break; }
          }
          if (found) {
            selectedId = found.id;
            dragStartWorld = w;
            dragOrigObj = JSON.parse(JSON.stringify(found));
            render();
          } else {
            selectedId = null;
            render();
          }
          return;
        }
        if (tool === 'pen' || tool === 'highlighter') {
          activeStroke = {
            id: uid(),
            kind: tool,
            color,
            width: lineWidth,
            points: [{ x: w.x, y: w.y }]
          };
          render();
          return;
        }
        if (tool === 'shape') {
          activeStroke = {
            id: uid(),
            kind: 'shape',
            shape: currentShape,
            x1: w.x, y1: w.y, x2: w.x, y2: w.y,
            color,
            width: lineWidth,
            dash: lineDash,
            fill: shapeFill
          };
          render();
        }
      });

      boardCanvas.addEventListener('pointermove', e => {
        if (!isPointerDown) return;
        const scr = getPointerScreen(e);

        if (tool === 'pan' && panStart) {
          panX = panStart.px + (e.clientX - panStart.x);
          panY = panStart.py + (e.clientY - panStart.y);
          render();
          return;
        }
        if (tool === 'laser') {
          laserPoints.push({ x: scr.x, y: scr.y, t: performance.now() });
          if (!laserRAF) laserRAF = requestAnimationFrame(renderLaser);
          return;
        }

        const snapped = (tool === 'pen' || tool === 'highlighter') ? snapToRuler(scr.x, scr.y) : scr;
        const w = screenToWorld(snapped.x, snapped.y);

        if (tool === 'eraser') {
          eraseAt(w.x, w.y);
          return;
        }
        if (tool === 'select' && resizeHandle) {
          const obj = resizeHandle.obj;
          if (obj.kind === 'sticky' || obj.kind === 'image') {
            obj.w = Math.max(48, dragOrigObj.w + (w.x - dragStartWorld.x));
            obj.h = Math.max(48, dragOrigObj.h + (w.y - dragStartWorld.y));
          } else if (obj.kind === 'shape') {
            obj.x2 = w.x; obj.y2 = w.y;
          }
          render();
          return;
        }
        if (tool === 'select' && selectedId && dragStartWorld && dragOrigObj) {
          const obj = currentPage().objects.find(o => o.id === selectedId);
          if (!obj) return;
          const dx = w.x - dragStartWorld.x, dy = w.y - dragStartWorld.y;
          if (Math.abs(dx) + Math.abs(dy) > 2 && !obj._histPushed) {
            pushHistory();
            obj._histPushed = true;
          }
          if (obj.kind === 'pen' || obj.kind === 'highlighter') {
            obj.points = dragOrigObj.points.map(p => ({ x: p.x + dx, y: p.y + dy }));
          } else if (obj.kind === 'shape') {
            obj.x1 = dragOrigObj.x1 + dx; obj.y1 = dragOrigObj.y1 + dy;
            obj.x2 = dragOrigObj.x2 + dx; obj.y2 = dragOrigObj.y2 + dy;
          } else {
            obj.x = dragOrigObj.x + dx; obj.y = dragOrigObj.y + dy;
          }
          render();
          return;
        }
        if ((tool === 'pen' || tool === 'highlighter') && activeStroke) {
          // Use coalesced events for ultra-smooth stylus/mouse ink when available
          const events = (e.getCoalescedEvents && !snapped.snapped) ? e.getCoalescedEvents() : [e];
          for (const ev of events) {
            const s = getPointerScreen(ev);
            const sp = snapToRuler(s.x, s.y);
            const wp = screenToWorld(sp.x, sp.y);
            const last = activeStroke.points[activeStroke.points.length - 1];
            if (!last || Math.hypot(wp.x - last.x, wp.y - last.y) >= 1.2 / zoom) {
              activeStroke.points.push({ x: wp.x, y: wp.y });
            }
          }
          render();
          return;
        }
        if (tool === 'shape' && activeStroke) {
          let tx = w.x, ty = w.y;
          if (e.shiftKey) {
            if (activeStroke.shape === 'line' || activeStroke.shape === 'arrow' || activeStroke.shape === 'darrow') {
              const ang = Math.round(Math.atan2(ty - activeStroke.y1, tx - activeStroke.x1) / (Math.PI / 4)) * (Math.PI / 4);
              const d = Math.hypot(tx - activeStroke.x1, ty - activeStroke.y1);
              tx = activeStroke.x1 + Math.cos(ang) * d;
              ty = activeStroke.y1 + Math.sin(ang) * d;
            } else {
              const side = Math.max(Math.abs(tx - activeStroke.x1), Math.abs(ty - activeStroke.y1));
              tx = activeStroke.x1 + Math.sign(tx - activeStroke.x1 || 1) * side;
              ty = activeStroke.y1 + Math.sign(ty - activeStroke.y1 || 1) * side;
            }
          }
          activeStroke.x2 = tx;
          activeStroke.y2 = ty;
          render();
        }
      });

      function finishPointer() {
        if (!isPointerDown) return;
        isPointerDown = false;
        panStart = null;
        if (tool === 'pan') boardCanvas.style.cursor = 'grab';
        if (resizeHandle) { resizeHandle = null; scheduleSave(); }
        if (dragOrigObj && selectedId) {
          const obj = currentPage().objects.find(o => o.id === selectedId);
          if (obj && obj._histPushed) { delete obj._histPushed; scheduleSave(); }
          dragStartWorld = null;
          dragOrigObj = null;
        }
        if (activeStroke) {
          pushHistory();
          currentPage().objects.push(activeStroke);
          activeStroke = null;
          scheduleSave();
          render();
        }
      }
      boardCanvas.addEventListener('pointerup', finishPointer);
      boardCanvas.addEventListener('pointercancel', finishPointer);

      // Double click text or sticky note to edit
      boardCanvas.addEventListener('dblclick', e => {
        const scr = getPointerScreen(e);
        const w = screenToWorld(scr.x, scr.y);
        const objs = currentPage().objects;
        for (let i = objs.length - 1; i >= 0; i--) {
          if ((objs[i].kind === 'text' || objs[i].kind === 'sticky') && hitTest(objs[i], w.x, w.y)) {
            openInlineEditor(objs[i].x, objs[i].y, objs[i], objs[i].kind === 'sticky');
            return;
          }
        }
      });

      function eraseAt(wx, wy) {
        const objs = currentPage().objects;
        for (let i = objs.length - 1; i >= 0; i--) {
          if (hitTest(objs[i], wx, wy) && !lastErasedIds.has(objs[i].id)) {
            if (lastErasedIds.size === 0) pushHistory();
            lastErasedIds.add(objs[i].id);
            objs.splice(i, 1);
            scheduleSave();
            render();
            break;
          }
        }
      }

      // Mouse wheel zoom & scroll
      boardCanvas.addEventListener('wheel', e => {
        e.preventDefault();
        const scr = getPointerScreen(e);
        if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > 0) {
          const factor = e.deltaY < 0 ? 1.09 : 0.92;
          zoomAt(scr.x, scr.y, zoom * factor);
        }
      }, { passive: false });

      function zoomAt(sx, sy, newZoom) {
        newZoom = Math.max(0.25, Math.min(4, newZoom));
        const wx = (sx - panX) / zoom;
        const wy = (sy - panY) / zoom;
        zoom = newZoom;
        panX = sx - wx * zoom;
        panY = sy - wy * zoom;
        render();
      }

      // --- Selection Floating Bar Actions ---
      document.getElementById('selDelBtn').addEventListener('click', () => {
        if (!selectedId) return;
        pushHistory();
        currentPage().objects = currentPage().objects.filter(o => o.id !== selectedId);
        selectedId = null;
        scheduleSave();
        render();
      });
      document.getElementById('selDupBtn').addEventListener('click', () => {
        const obj = currentPage().objects.find(o => o.id === selectedId);
        if (!obj) return;
        pushHistory();
        const clone = JSON.parse(JSON.stringify(obj));
        clone.id = uid();
        if (clone.kind === 'pen' || clone.kind === 'highlighter') clone.points.forEach(p => { p.x += 24; p.y += 24; });
        else if (clone.kind === 'shape') { clone.x1 += 24; clone.y1 += 24; clone.x2 += 24; clone.y2 += 24; }
        else { clone.x += 24; clone.y += 24; }
        currentPage().objects.push(clone);
        selectedId = clone.id;
        scheduleSave();
        render();
      });
      document.getElementById('selFrontBtn').addEventListener('click', () => {
        const idx = currentPage().objects.findIndex(o => o.id === selectedId);
        if (idx < 0) return;
        pushHistory();
        const [item] = currentPage().objects.splice(idx, 1);
        currentPage().objects.push(item);
        scheduleSave();
        render();
      });
      document.getElementById('selBackBtn').addEventListener('click', () => {
        const idx = currentPage().objects.findIndex(o => o.id === selectedId);
        if (idx <= 0) return;
        pushHistory();
        const [item] = currentPage().objects.splice(idx, 1);
        currentPage().objects.unshift(item);
        scheduleSave();
        render();
      });
      document.getElementById('selEditBtn').addEventListener('click', () => {
        const obj = currentPage().objects.find(o => o.id === selectedId);
        if (obj) openInlineEditor(obj.x, obj.y, obj, obj.kind === 'sticky');
      });

      // --- Palette & Style Controls ---
      function buildPalette() {
        const container = document.getElementById('colorPalette');
        const list = isDarkBg(currentPage().bg) ? PALETTE_DARK : PALETTE_LIGHT;
        if (!list.includes(color) && !color.startsWith('#custom')) {
          // keep custom color if user chose it
        }
        container.innerHTML = '';
        list.forEach(hex => {
          const btn = document.createElement('button');
          btn.className = 'swatch' + (color.toLowerCase() === hex.toLowerCase() ? ' active' : '');
          btn.style.background = hex;
          btn.title = hex;
          btn.addEventListener('click', () => setColor(hex));
          container.appendChild(btn);
        });
      }
      function setColor(hex) {
        color = hex;
        document.getElementById('customColorInput').value = hex;
        document.querySelectorAll('#colorPalette .swatch').forEach(s => {
          s.classList.toggle('active', s.title.toLowerCase() === hex.toLowerCase());
        });
        if (selectedId) {
          const obj = currentPage().objects.find(o => o.id === selectedId);
          if (obj && obj.kind !== 'image' && obj.kind !== 'sticky') {
            pushHistory();
            obj.color = hex;
            scheduleSave();
            render();
          }
        }
      }
      document.getElementById('customColorInput').addEventListener('input', e => setColor(e.target.value));

      function setLineWidth(val) {
        lineWidth = parseFloat(val);
        document.getElementById('sizeSlider').value = lineWidth;
        document.getElementById('sizeReadout').textContent = lineWidth % 1 === 0 ? lineWidth : lineWidth.toFixed(1);
        document.querySelectorAll('.size-btn').forEach(b => {
          b.classList.toggle('active', Math.abs(parseFloat(b.dataset.size) - lineWidth) < 0.6);
        });
      }
      document.querySelectorAll('.size-btn').forEach(b => b.addEventListener('click', () => setLineWidth(b.dataset.size)));
      document.getElementById('sizeSlider').addEventListener('input', e => setLineWidth(e.target.value));
      document.getElementById('dashToggleBtn').addEventListener('click', e => {
        lineDash = !lineDash;
        e.currentTarget.classList.toggle('active', lineDash);
      });
      document.getElementById('fillToggleBtn').addEventListener('click', e => {
        shapeFill = !shapeFill;
        e.currentTarget.classList.toggle('active', shapeFill);
      });

      // --- Popovers Management ---
      function closePopovers() {
        document.querySelectorAll('.popover-panel').forEach(p => p.classList.remove('open'));
      }
      document.querySelectorAll('.tool-dock .tool-btn[data-tool]').forEach(btn => {
        btn.addEventListener('click', () => {
          const t = btn.dataset.tool;
          setTool(t);
          if (t === 'shape') document.getElementById('shapesPopover').classList.toggle('open');
          else if (t === 'sticky') document.getElementById('stickyPopover').classList.toggle('open');
          else closePopovers();
        });
      });
      document.querySelectorAll('#shapesPopover [data-shape]').forEach(b => {
        b.addEventListener('click', () => {
          currentShape = b.dataset.shape;
          document.querySelectorAll('#shapesPopover [data-shape]').forEach(x => x.classList.remove('active'));
          b.classList.add('active');
          setTool('shape');
          closePopovers();
          showToast(b.title);
        });
      });
      document.querySelectorAll('#stickyPopover [data-sticky]').forEach(b => {
        b.addEventListener('click', () => {
          stickyColor = b.dataset.sticky;
          document.querySelectorAll('#stickyPopover [data-sticky]').forEach(x => x.classList.remove('active'));
          b.classList.add('active');
          setTool('sticky');
          closePopovers();
        });
      });
      document.getElementById('bgBtn').addEventListener('click', () => {
        const pop = document.getElementById('bgPopover');
        const wasOpen = pop.classList.contains('open');
        closePopovers();
        if (!wasOpen) {
          document.querySelectorAll('#bgPopover .bg-card').forEach(c => {
            c.classList.toggle('active', c.dataset.bg === currentPage().bg);
          });
          pop.classList.add('open');
        }
      });
      document.querySelectorAll('#bgPopover .bg-card').forEach(c => {
        c.addEventListener('click', () => {
          const prevDark = isDarkBg(currentPage().bg);
          currentPage().bg = c.dataset.bg;
          const nowDark = isDarkBg(c.dataset.bg);
          if (nowDark && !prevDark && color === '#0f172a') color = '#f8fafc';
          if (!nowDark && prevDark && color === '#f8fafc') color = '#0f172a';
          buildPalette();
          scheduleSave();
          render();
          closePopovers();
        });
      });

      // --- Image Upload ---
      document.getElementById('imageToolBtn').addEventListener('click', () => document.getElementById('imageFileInput').click());
      document.getElementById('imageFileInput').addEventListener('change', e => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = ev => {
          const im = new Image();
          im.onload = () => {
            const maxDim = 900;
            let nw = im.width, nh = im.height;
            if (Math.max(nw, nh) > maxDim) {
              const scale = maxDim / Math.max(nw, nh);
              nw = Math.round(nw * scale); nh = Math.round(nh * scale);
            }
            const tc = document.createElement('canvas');
            tc.width = nw; tc.height = nh;
            tc.getContext('2d').drawImage(im, 0, 0, nw, nh);
            const dataUrl = tc.toDataURL('image/jpeg', 0.85);
            const drawW = Math.min(460, nw);
            const drawH = Math.round(drawW * (nh / nw));
            const center = screenToWorld(canvasStage.clientWidth / 2, canvasStage.clientHeight / 2);
            pushHistory();
            const obj = { id: uid(), kind: 'image', src: dataUrl, x: center.x - drawW / 2, y: center.y - drawH / 2, w: drawW, h: drawH };
            currentPage().objects.push(obj);
            selectedId = obj.id;
            setTool('select');
            scheduleSave();
            render();
            showToast(state.lang === 'ar' ? 'تم إدراج الصورة بنجاح' : 'Image added');
          };
          im.src = ev.target.result;
        };
        reader.readAsDataURL(file);
        e.target.value = '';
      });

      // --- Ruler Drag & Rotate ---
      function updateRulerTransform() {
        rulerEl.style.left = rulerX + 'px';
        rulerEl.style.top = rulerY + 'px';
        rulerEl.style.transform = `rotate(${rulerAngle}deg)`;
        document.getElementById('rulerAngleLabel').textContent = `${rulerAngle}° · ${state.lang === 'ar' ? 'مسطرة' : 'Ruler'}`;
      }
      function toggleRuler() {
        rulerOpen = !rulerOpen;
        rulerEl.classList.toggle('open', rulerOpen);
        document.getElementById('rulerToggleBtn').classList.toggle('active', rulerOpen);
        if (rulerOpen) updateRulerTransform();
      }
      document.getElementById('rulerToggleBtn').addEventListener('click', toggleRuler);
      document.getElementById('rulerClose').addEventListener('click', toggleRuler);
      document.getElementById('rulerRotNeg').addEventListener('click', e => { e.stopPropagation(); rulerAngle = (rulerAngle - 15) % 360; updateRulerTransform(); });
      document.getElementById('rulerRotPos').addEventListener('click', e => { e.stopPropagation(); rulerAngle = (rulerAngle + 15) % 360; updateRulerTransform(); });
      document.getElementById('rulerRotZero').addEventListener('click', e => { e.stopPropagation(); rulerAngle = 0; updateRulerTransform(); });

      let rDrag = null;
      rulerEl.addEventListener('pointerdown', e => {
        if (e.target.closest('button')) return;
        e.stopPropagation();
        rulerEl.setPointerCapture(e.pointerId);
        rDrag = { x: e.clientX, y: e.clientY, rx: rulerX, ry: rulerY };
      });
      rulerEl.addEventListener('pointermove', e => {
        if (!rDrag) return;
        rulerX = rDrag.rx + (e.clientX - rDrag.x);
        rulerY = rDrag.ry + (e.clientY - rDrag.y);
        updateRulerTransform();
      });
      rulerEl.addEventListener('pointerup', () => rDrag = null);

      // --- Math Symbols Widget ---
      const mathGrid = document.getElementById('mathGrid');
      MATH_SYMBOLS.forEach(sym => {
        const b = document.createElement('button');
        b.className = 'sym-btn';
        b.textContent = sym;
        b.addEventListener('click', () => {
          const c = screenToWorld(canvasStage.clientWidth / 2 + (Math.random() * 40 - 20), canvasStage.clientHeight / 2 + (Math.random() * 40 - 20));
          pushHistory();
          const obj = { id: uid(), kind: 'text', x: c.x - 12, y: c.y - 18, text: sym, color, fontSize: 40 };
          currentPage().objects.push(obj);
          selectedId = obj.id;
          scheduleSave();
          render();
        });
        mathGrid.appendChild(b);
      });
      document.getElementById('mathBtn').addEventListener('click', () => {
        document.getElementById('timerWidget').classList.remove('open');
        document.getElementById('mathWidget').classList.toggle('open');
      });
      document.getElementById('closeMathBtn').addEventListener('click', () => document.getElementById('mathWidget').classList.remove('open'));

      // --- Classroom Timer Widget ---
      function fmtTime(sec) {
        const m = Math.floor(sec / 60), s = sec % 60;
        return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
      }
      function updateTimerUI() {
        document.getElementById('timerDisplay').textContent = fmtTime(timerRemaining);
        document.getElementById('timerBar').style.width = (timerTotal ? (timerRemaining / timerTotal) * 100 : 0) + '%';
        document.getElementById('timerTopLabel').textContent = timerInterval ? fmtTime(timerRemaining) : I18N[state.lang].timer;
      }
      function playChime() {
        try {
          const ac = new (window.AudioContext || window.webkitAudioContext)();
          [523.25, 659.25, 783.99].forEach((freq, i) => {
            const osc = ac.createOscillator(), g = ac.createGain();
            osc.frequency.value = freq;
            osc.type = 'sine';
            g.gain.setValueAtTime(0.001, ac.currentTime + i * 0.16);
            g.gain.exponentialRampToValueAtTime(0.14, ac.currentTime + i * 0.16 + 0.03);
            g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + i * 0.16 + 0.45);
            osc.connect(g); g.connect(ac.destination);
            osc.start(ac.currentTime + i * 0.16);
            osc.stop(ac.currentTime + i * 0.16 + 0.5);
          });
        } catch (_) {}
      }
      document.getElementById('timerBtn').addEventListener('click', () => {
        document.getElementById('mathWidget').classList.remove('open');
        document.getElementById('timerWidget').classList.toggle('open');
      });
      document.getElementById('closeTimerBtn').addEventListener('click', () => document.getElementById('timerWidget').classList.remove('open'));
      document.querySelectorAll('.timer-preset').forEach(b => b.addEventListener('click', () => {
        clearInterval(timerInterval); timerInterval = null;
        timerTotal = timerRemaining = parseInt(b.dataset.sec, 10);
        document.getElementById('timerStartBtn').textContent = I18N[state.lang].start;
        updateTimerUI();
      }));
      document.getElementById('timerStartBtn').addEventListener('click', () => {
        if (timerInterval) {
          clearInterval(timerInterval); timerInterval = null;
          document.getElementById('timerStartBtn').textContent = I18N[state.lang].start;
        } else {
          if (timerRemaining <= 0) timerRemaining = timerTotal;
          document.getElementById('timerStartBtn').textContent = I18N[state.lang].pause;
          timerInterval = setInterval(() => {
            timerRemaining--;
            if (timerRemaining <= 0) {
              timerRemaining = 0;
              clearInterval(timerInterval); timerInterval = null;
              document.getElementById('timerStartBtn').textContent = I18N[state.lang].start;
              playChime();
              showToast(state.lang === 'ar' ? 'انتهى وقت النشاط!' : 'Time is up!');
            }
            updateTimerUI();
          }, 1000);
        }
        updateTimerUI();
      });
      document.getElementById('timerResetBtn').addEventListener('click', () => {
        clearInterval(timerInterval); timerInterval = null;
        timerRemaining = timerTotal;
        document.getElementById('timerStartBtn').textContent = I18N[state.lang].start;
        updateTimerUI();
      });

      // --- Multi-Page Lesson Management ---
      function switchPage(idx) {
        if (idx < 0 || idx >= state.pages.length) return;
        commitInlineEditor();
        state.activePageIndex = idx;
        selectedId = null;
        history = []; redoStack = [];
        updateUndoRedoUI();
        buildPalette();
        scheduleSave();
        render();
      }
      function addPage() {
        if (state.plan === 'free' && state.pages.length >= FREE_PAGE_LIMIT) {
          showToast(state.lang === 'ar' ? 'وصلت لحد الصفحات المجانية (5) — جرّب خطة Pro' : 'Free plan limit reached (5 pages)');
          openModal('plansModal');
          return;
        }
        const n = state.pages.length + 1;
        state.pages.push({ id: uid(), name: (state.lang === 'ar' ? 'صفحة ' : 'Page ') + n, bg: currentPage().bg, objects: [] });
        switchPage(state.pages.length - 1);
        showToast(state.lang === 'ar' ? 'تمت إضافة صفحة جديدة' : 'New page added');
      }
      document.getElementById('addPageBtn').addEventListener('click', addPage);
      document.getElementById('modalAddPageBtn').addEventListener('click', () => { addPage(); renderPagesGrid(); });
      document.getElementById('prevPageBtn').addEventListener('click', () => switchPage(state.activePageIndex - 1));
      document.getElementById('nextPageBtn').addEventListener('click', () => switchPage(state.activePageIndex + 1));

      function renderPageThumb(page) {
        const tc = document.createElement('canvas');
        tc.width = 240; tc.height = 140;
        const tctx = tc.getContext('2d');
        tctx.fillStyle = page.bg === 'dark' ? '#18212f' : page.bg === 'green' ? '#1c4b39' : (page.bg === 'cream' || page.bg === 'arabic') ? '#faf6ee' : '#ffffff';
        tctx.fillRect(0, 0, 240, 140);
        tctx.save();
        tctx.scale(0.22, 0.22);
        tctx.translate(120, 60);
        const d = isDarkBg(page.bg);
        for (const o of page.objects) {
          if (o.kind === 'pen' || o.kind === 'highlighter') drawStroke(tctx, o, d);
          else if (o.kind === 'shape') drawShape(tctx, o);
          else if (o.kind === 'sticky') drawSticky(tctx, o);
          else if (o.kind === 'text') drawTextObj(tctx, o);
        }
        tctx.restore();
        return tc.toDataURL('image/png');
      }
      function renderPagesGrid() {
        const grid = document.getElementById('pagesGrid');
        grid.innerHTML = '';
        document.getElementById('pagesLimitNote').textContent = state.plan === 'free'
          ? `الخطة المجانية: ${state.pages.length} / ${FREE_PAGE_LIMIT} صفحات`
          : `خطة ${state.plan === 'school' ? 'المدارس' : 'Pro'}: صفحات غير محدودة (${state.pages.length})`;
        state.pages.forEach((p, i) => {
          const card = document.createElement('div');
          card.className = 'page-card' + (i === state.activePageIndex ? ' active' : '');
          card.innerHTML = `
            <img class="page-thumb" src="${renderPageThumb(p)}" alt="${p.name}" />
            <div style="display:flex;align-items:center;justify-content:space-between;margin-top:6px;">
              <span style="font-size:12px;font-weight:700;">${p.name}</span>
              ${state.pages.length > 1 ? `<button class="icon-btn del-p" style="height:22px;min-width:22px;font-size:11px;color:#dc2626;" title="حذف الصفحة">✕</button>` : ''}
            </div>`;
          card.addEventListener('click', e => {
            if (e.target.closest('.del-p')) {
              e.stopPropagation();
              state.pages.splice(i, 1);
              if (state.activePageIndex >= state.pages.length) state.activePageIndex = state.pages.length - 1;
              switchPage(state.activePageIndex);
              renderPagesGrid();
              return;
            }
            switchPage(i);
            closeModals();
          });
          grid.appendChild(card);
        });
      }
      document.getElementById('pagesOverviewBtn').addEventListener('click', () => { renderPagesGrid(); openModal('pagesModal'); });

      // --- Clear Current Page ---
      document.getElementById('clearPageBtn').addEventListener('click', () => {
        if (!currentPage().objects.length) return;
        if (!confirm(state.lang === 'ar' ? 'هل تريد مسح جميع العناصر من الصفحة الحالية؟ (يمكنك التراجع بـ Ctrl+Z)' : 'Clear all items on this page?')) return;
        pushHistory();
        currentPage().objects = [];
        selectedId = null;
        scheduleSave();
        render();
      });

      // --- Sample Lesson Demo ---
      document.getElementById('loadSampleBtn').addEventListener('click', () => {
        const cx = canvasStage.clientWidth / 2;
        const cy = canvasStage.clientHeight / 2;
        panX = 0; panY = 0; zoom = 1;
        pushHistory();
        currentPage().bg = 'grid';
        currentPage().objects = [
          { id: uid(), kind: 'text', x: cx - 190, y: Math.max(76, cy - 205), text: 'نظرية فيثاغورس — مثال تطبيقي', color: '#1d4ed8', fontSize: 28 },
          { id: uid(), kind: 'shape', shape: 'rtriangle', x1: cx - 180, y1: cy - 110, x2: cx + 40, y2: cy + 80, color: '#0f172a', width: 4, fill: true, dash: false },
          { id: uid(), kind: 'text', x: cx - 258, y: cy - 25, text: 'أ = 3', color: '#dc2626', fontSize: 24 },
          { id: uid(), kind: 'text', x: cx - 95, y: cy + 92, text: 'ب = 4', color: '#16a34a', fontSize: 24 },
          { id: uid(), kind: 'text', x: cx - 55, y: cy - 45, text: 'ج = ؟', color: '#7c3aed', fontSize: 26 },
          { id: uid(), kind: 'shape', shape: 'arrow', x1: cx + 65, y1: cy - 10, x2: cx + 135, y2: cy - 10, color: '#ea580c', width: 4, dash: false, fill: false },
          { id: uid(), kind: 'sticky', x: cx + 150, y: cy - 105, w: 205, h: 165, bg: '#fef08a', text: 'الحل:\nج² = أ² + ب²\nج² = 9 + 16 = 25\n∴ ج = 5 سم ✓' },
          { id: uid(), kind: 'highlighter', color: '#fde047', width: 6, points: [{ x: cx - 205, y: Math.max(94, cy - 184) }, { x: cx + 170, y: Math.max(94, cy - 184) }] }
        ];
        buildPalette();
        scheduleSave();
        render();
        showToast('تم تحميل مثال درس رياضيات — جرّب تعديله أو الكتابة فوقه!');
      });

      // --- Plan & Feature Sync (Ad-free Model) ---
      function updateBillingPrices() {
        const monthly = state.billing !== 'yearly';
        document.getElementById('billMonthlyBtn').className = monthly ? 'icon-btn active' : 'icon-btn subtle-border';
        document.getElementById('billYearlyBtn').className = monthly ? 'icon-btn subtle-border' : 'icon-btn active';
        document.getElementById('proPriceVal').textContent = monthly ? '9 ر.س' : '7 ر.س';
        document.getElementById('proPriceSub').textContent = monthly ? '/ شهرياً (~$2.4)' : '/ شهرياً (84 ر.س سنوياً)';
        document.getElementById('schoolPriceVal').textContent = monthly ? '49 ر.س' : '39 ر.س';
        document.getElementById('schoolPriceSub').textContent = monthly ? '/ شهرياً (~$13)' : '/ شهرياً (468 ر.س سنوياً)';
      }
      function applyPlanUI() {
        const isFree = state.plan === 'free';
        const isSchool = state.plan === 'school';
        const badge = document.getElementById('activePlanBadge');
        if (isFree) {
          badge.textContent = state.lang === 'ar' ? 'مجاني' : 'Free';
          badge.classList.remove('pro');
        } else {
          badge.textContent = isSchool ? 'Schools' : 'Pro ✨';
          badge.classList.add('pro');
        }
        document.getElementById('schoolBrandBtn').style.display = isSchool ? 'inline-flex' : 'none';
        updateBillingPrices();
        setTimeout(resizeCanvases, 20);
      }
      document.getElementById('plansBtn').addEventListener('click', () => openModal('plansModal'));
      document.getElementById('selectFreeBtn').addEventListener('click', () => {
        state.plan = 'free'; applyPlanUI(); scheduleSave(); closeModals();
        showToast('تم تفعيل الوضع المجاني (بدون إعلانات!)');
      });
      document.getElementById('selectProBtn').addEventListener('click', () => {
        state.plan = 'pro'; applyPlanUI(); scheduleSave(); closeModals();
        showToast('تم تفعيل معاينة معلم Pro — تم فتح كل القوالب والصفحات غير المحدودة!');
      });
      document.getElementById('selectSchoolBtn').addEventListener('click', () => {
        state.plan = 'school';
        if (!state.schoolName) state.schoolName = 'مدرستي التعليمية';
        applyPlanUI(); scheduleSave(); closeModals(); render();
        showToast('تم تفعيل معاينة المدارس — اضغط زر "الشعار" لتخصيص اسم مدرستك!');
      });
      document.getElementById('billMonthlyBtn').addEventListener('click', () => {
        state.billing = 'monthly'; updateBillingPrices(); scheduleSave();
      });
      document.getElementById('billYearlyBtn').addEventListener('click', () => {
        state.billing = 'yearly'; updateBillingPrices(); scheduleSave();
      });

      // --- Extra Monetization Quick Links ---
      document.getElementById('openTemplatesFromPlans').addEventListener('click', () => {
        renderTemplatesGrid(); openModal('templatesModal');
      });
      document.getElementById('openSponsorInfoBtn').addEventListener('click', () => openModal('aboutModal'));
      document.getElementById('openSupportInfoBtn').addEventListener('click', () => openModal('aboutModal'));
      document.getElementById('aboutBtn').addEventListener('click', () => openModal('aboutModal'));
      document.getElementById('supportToastBtn').addEventListener('click', () => {
        navigator.clipboard?.writeText(location.href).catch(() => {});
        showToast('تم نسخ رابط الموقع لمشاركته — شكراً لدعمك!');
      });

      // --- School Branding Modal ---
      document.getElementById('schoolBrandBtn').addEventListener('click', () => {
        document.getElementById('schoolNameInput').value = state.schoolName || '';
        document.getElementById('schoolColorInput').value = state.schoolColor || '#0d9488';
        openModal('brandModal');
      });
      document.getElementById('saveBrandBtn').addEventListener('click', () => {
        state.schoolName = document.getElementById('schoolNameInput').value.trim();
        state.schoolColor = document.getElementById('schoolColorInput').value || '#0d9488';
        scheduleSave(); closeModals(); render();
        showToast(state.schoolName ? 'تم تحديث شعار المدرسة على السبورة!' : 'تم إخفاء الشعار');
      });
      document.getElementById('clearBrandBtn').addEventListener('click', () => {
        state.schoolName = '';
        document.getElementById('schoolNameInput').value = '';
        scheduleSave(); closeModals(); render();
        showToast('تم إخفاء الشعار');
      });

      // --- Ready-to-Use Lesson Templates Library ---
      const TEMPLATES = [
        {
          id: 'arabic_sheet', tier: 'free', icon: '✍️', bgPreview: '#faf6ee',
          title: 'ورقة خط عربي وتهجئة', desc: 'سطور خط عربي واضحة مع عنوان الدرس',
          build(cx, cy) {
            return {
              bg: 'arabic',
              objects: [
                { id: uid(), kind: 'text', x: cx - 130, y: Math.max(70, cy - 190), text: 'تدريب الخط العربي والإملاء', color: '#1d4ed8', fontSize: 28 },
                { id: uid(), kind: 'sticky', x: cx + 190, y: Math.max(70, cy - 195), w: 170, h: 90, bg: '#fef08a', text: 'الاسم: ________\nالتاريخ: ___/___' }
              ]
            };
          }
        },
        {
          id: 'lesson_plan', tier: 'free', icon: '📋', bgPreview: '#f8fafc',
          title: 'تحضير درس سريع', desc: '4 مربعات: الهدف، التمهيد، الشرح، الواجب',
          build(cx, cy) {
            const top = Math.max(82, cy - 165);
            return {
              bg: 'dots',
              objects: [
                { id: uid(), kind: 'text', x: cx - 110, y: top - 42, text: 'عنوان الدرس: __________', color: '#0f172a', fontSize: 26 },
                { id: uid(), kind: 'shape', shape: 'rrect', x1: cx + 15, y1: top, x2: cx + 310, y2: top + 145, color: '#0d9488', width: 2.5, fill: true, dash: false },
                { id: uid(), kind: 'text', x: cx + 170, y: top + 14, text: '1. أهداف الدرس', color: '#0d9488', fontSize: 19 },
                { id: uid(), kind: 'shape', shape: 'rrect', x1: cx - 310, y1: top, x2: cx - 15, y2: top + 145, color: '#1d4ed8', width: 2.5, fill: true, dash: false },
                { id: uid(), kind: 'text', x: cx - 140, y: top + 14, text: '2. التمهيد', color: '#1d4ed8', fontSize: 19 },
                { id: uid(), kind: 'shape', shape: 'rrect', x1: cx + 15, y1: top + 165, x2: cx + 310, y2: top + 310, color: '#ea580c', width: 2.5, fill: true, dash: false },
                { id: uid(), kind: 'text', x: cx + 180, y: top + 179, text: '3. خطوات الشرح', color: '#ea580c', fontSize: 19 },
                { id: uid(), kind: 'shape', shape: 'rrect', x1: cx - 310, y1: top + 165, x2: cx - 15, y2: top + 310, color: '#7c3aed', width: 2.5, fill: true, dash: false },
                { id: uid(), kind: 'text', x: cx - 160, y: top + 179, text: '4. التقويم والواجب', color: '#7c3aed', fontSize: 19 }
              ]
            };
          }
        },
        {
          id: 'comparison', tier: 'free', icon: '⚖️', bgPreview: '#f8fafc',
          title: 'مقارنة بين مفهومين', desc: 'جدول من عمودين للمراجعة والمقارنات',
          build(cx, cy) {
            const top = Math.max(85, cy - 170);
            return {
              bg: 'white',
              objects: [
                { id: uid(), kind: 'text', x: cx - 95, y: top - 38, text: 'مقارنة سريعة', color: '#0f172a', fontSize: 28 },
                { id: uid(), kind: 'shape', shape: 'line', x1: cx, y1: top + 12, x2: cx, y2: top + 320, color: '#0f172a', width: 3, fill: false, dash: false },
                { id: uid(), kind: 'shape', shape: 'line', x1: cx - 300, y1: top + 64, x2: cx + 300, y2: top + 64, color: '#0f172a', width: 3, fill: false, dash: false },
                { id: uid(), kind: 'text', x: cx + 95, y: top + 20, text: 'المفهوم الأول', color: '#0d9488', fontSize: 22 },
                { id: uid(), kind: 'text', x: cx - 210, y: top + 20, text: 'المفهوم الثاني', color: '#dc2626', fontSize: 22 }
              ]
            };
          }
        },
        {
          id: 'mind_map', tier: 'pro', icon: '🧠', bgPreview: '#f0fdfa',
          title: 'خريطة ذهنية متفرعة', desc: 'فكرة رئيسية مع 4 تفرعات جاهزة للشرح',
          build(cx, cy) {
            return {
              bg: 'dots',
              objects: [
                { id: uid(), kind: 'shape', shape: 'ellipse', x1: cx - 90, y1: cy - 42, x2: cx + 90, y2: cy + 42, color: '#0d9488', width: 3.5, fill: true, dash: false },
                { id: uid(), kind: 'text', x: cx - 60, y: cy - 14, text: 'الفكرة الرئيسية', color: '#0f172a', fontSize: 20 },
                { id: uid(), kind: 'shape', shape: 'arrow', x1: cx + 88, y1: cy - 22, x2: cx + 190, y2: cy - 95, color: '#1d4ed8', width: 2.5, fill: false, dash: false },
                { id: uid(), kind: 'shape', shape: 'arrow', x1: cx - 88, y1: cy - 22, x2: cx - 190, y2: cy - 95, color: '#ea580c', width: 2.5, fill: false, dash: false },
                { id: uid(), kind: 'shape', shape: 'arrow', x1: cx + 88, y1: cy + 22, x2: cx + 190, y2: cy + 95, color: '#16a34a', width: 2.5, fill: false, dash: false },
                { id: uid(), kind: 'shape', shape: 'arrow', x1: cx - 88, y1: cy + 22, x2: cx - 190, y2: cy + 95, color: '#7c3aed', width: 2.5, fill: false, dash: false },
                { id: uid(), kind: 'sticky', x: cx + 195, y: cy - 145, w: 145, h: 85, bg: '#bfdbfe', text: 'نقطة 1' },
                { id: uid(), kind: 'sticky', x: cx - 340, y: cy - 145, w: 145, h: 85, bg: '#fed7aa', text: 'نقطة 2' },
                { id: uid(), kind: 'sticky', x: cx + 195, y: cy + 65, w: 145, h: 85, bg: '#bbf7d0', text: 'نقطة 3' },
                { id: uid(), kind: 'sticky', x: cx - 340, y: cy + 65, w: 145, h: 85, bg: '#fbcfe8', text: 'نقطة 4' }
              ]
            };
          }
        },
        {
          id: 'math_graph', tier: 'pro', icon: '📈', bgPreview: '#f8fafc',
          title: 'شبكة رياضيات وإحداثيات', desc: 'محاور س/ص كبيرة مع ملاحظة للقوانين',
          build(cx, cy) {
            return {
              bg: 'grid',
              objects: [
                { id: uid(), kind: 'text', x: cx - 110, y: Math.max(76, cy - 205), text: 'التمثيل البياني للدالة', color: '#1d4ed8', fontSize: 25 },
                { id: uid(), kind: 'shape', shape: 'axes', x1: cx - 220, y1: cy - 150, x2: cx + 160, y2: cy + 160, color: '#0f172a', width: 3, fill: false, dash: false },
                { id: uid(), kind: 'sticky', x: cx + 185, y: cy - 120, w: 175, h: 150, bg: '#fef08a', text: 'المعادلة:\nص = م س + ج\n\nالميل = ____\nالمقطع = ____' }
              ]
            };
          }
        },
        {
          id: 'quiz_sheet', tier: 'pro', icon: '📝', bgPreview: '#fffdf8',
          title: 'اختبار أو سؤال قصير', desc: 'نموذج جاهز لأسئلة الحصة مع خانة الدرجة',
          build(cx, cy) {
            const top = Math.max(82, cy - 180);
            return {
              bg: 'lined',
              objects: [
                { id: uid(), kind: 'text', x: cx - 105, y: top, text: 'اختبار سريع — الصف: ___', color: '#0f172a', fontSize: 26 },
                { id: uid(), kind: 'sticky', x: cx - 320, y: top - 6, w: 145, h: 72, bg: '#bbf7d0', text: 'الدرجة:\n     / 10' },
                { id: uid(), kind: 'text', x: cx + 100, y: top + 85, text: 'س1: ___________________', color: '#1d4ed8', fontSize: 21 },
                { id: uid(), kind: 'text', x: cx + 100, y: top + 185, text: 'س2: ___________________', color: '#0d9488', fontSize: 21 },
                { id: uid(), kind: 'text', x: cx + 100, y: top + 285, text: 'س3: ___________________', color: '#dc2626', fontSize: 21 }
              ]
            };
          }
        }
      ];

      function renderTemplatesGrid() {
        const grid = document.getElementById('templatesGrid');
        grid.innerHTML = '';
        TEMPLATES.forEach(tpl => {
          const locked = tpl.tier === 'pro' && state.plan === 'free';
          const btn = document.createElement('button');
          btn.className = 'template-card';
          btn.innerHTML = `
            <div class="template-preview" style="background:${tpl.bgPreview};">
              <span>${tpl.icon}</span>
              <span class="template-tag ${tpl.tier === 'pro' ? 'pro' : ''}">${tpl.tier === 'pro' ? (locked ? '🔒 Pro' : 'Pro') : 'مجاني'}</span>
            </div>
            <div style="font-size:13.5px;font-weight:800;">${tpl.title}</div>
            <div style="font-size:11.5px;color:var(--muted-foreground, #64748b);line-height:1.45;">${tpl.desc}</div>
          `;
          btn.addEventListener('click', () => {
            if (locked) {
              closeModals();
              showToast('هذا القالب ضمن خطة معلم Pro (9 ر.س) — فعّل المعاينة لتجربته!');
              openModal('plansModal');
              return;
            }
            const cx = canvasStage.clientWidth / 2;
            const cy = canvasStage.clientHeight / 2;
            panX = 0; panY = 0; zoom = 1;
            const data = tpl.build(cx, cy);
            if (currentPage().objects.length > 0) {
              if (state.plan === 'free' && state.pages.length >= FREE_PAGE_LIMIT) {
                showToast('وصلت لحد الصفحات المجانية (5) — سيتم استبدال الصفحة الحالية');
              } else {
                state.pages.push({ id: uid(), name: tpl.title, bg: data.bg, objects: [] });
                state.activePageIndex = state.pages.length - 1;
              }
            }
            pushHistory();
            currentPage().bg = data.bg;
            currentPage().objects = data.objects;
            buildPalette();
            scheduleSave();
            closeModals();
            render();
            showToast(`تم تجهيز قالب "${tpl.title}" بنجاح!`);
          });
          grid.appendChild(btn);
        });
      }
      document.getElementById('templatesBtn').addEventListener('click', () => {
        renderTemplatesGrid();
        openModal('templatesModal');
      });

      // --- Export / Import ---
      document.getElementById('exportBtn').addEventListener('click', () => openModal('exportModal'));
      document.getElementById('exportPngBtn').addEventListener('click', () => {
        const prevSel = selectedId;
        selectedId = null; render();
        const url = boardCanvas.toDataURL('image/png');
        selectedId = prevSel; render();
        const a = document.createElement('a');
        a.download = `${(state.title || 'saboora').replace(/\s+/g, '-')}-p${state.activePageIndex + 1}.png`;
        a.href = url; a.click();
        closeModals();
        showToast('تم تنزيل صورة السبورة بنجاح');
      });
      document.getElementById('printPdfBtn').addEventListener('click', () => {
        closeModals();
        setTimeout(() => window.print(), 150);
      });
      document.getElementById('exportJsonBtn').addEventListener('click', () => {
        const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.download = `${(state.title || 'saboora').replace(/\s+/g, '-')}.saboora.json`;
        a.href = url; a.click();
        URL.revokeObjectURL(url);
        closeModals();
        showToast('تم حفظ نسخة احتياطية من الدرس');
      });
      document.getElementById('importJsonBtn').addEventListener('click', () => document.getElementById('jsonFileInput').click());
      document.getElementById('jsonFileInput').addEventListener('change', e => {
        const f = e.target.files[0]; if (!f) return;
        const r = new FileReader();
        r.onload = ev => {
          try {
            const parsed = JSON.parse(ev.target.result);
            if (parsed.pages && parsed.pages.length) {
              state = { ...state, ...parsed, activePageIndex: 0 };
              document.getElementById('lessonTitle').value = state.title;
              applyPlanUI(); buildPalette(); scheduleSave(); render(); closeModals();
              showToast('تم فتح الدرس بنجاح');
            }
          } catch (_) { showToast('ملف غير صالح'); }
        };
        r.readAsText(f);
        e.target.value = '';
      });

      // --- Share Modal ---
      function updateShareUrl(mode = 'view') {
        const base = 'https://saboora.app/room/' + state.roomCode + (mode === 'edit' ? '?mode=collab' : '?mode=view');
        document.getElementById('shareLinkInput').value = base;
      }
      document.getElementById('shareBtn').addEventListener('click', () => { updateShareUrl('view'); openModal('shareModal'); });
      document.getElementById('shareViewOnly').addEventListener('click', () => {
        document.getElementById('shareViewOnly').className = 'icon-btn active';
        document.getElementById('shareCollab').className = 'icon-btn subtle-border';
        updateShareUrl('view');
      });
      document.getElementById('shareCollab').addEventListener('click', () => {
        if (state.plan === 'free') {
          showToast('التحرير المشترك المباشر ضمن خطة معلم Pro');
          openModal('plansModal');
          return;
        }
        document.getElementById('shareCollab').className = 'icon-btn active';
        document.getElementById('shareViewOnly').className = 'icon-btn subtle-border';
        updateShareUrl('edit');
      });
      document.getElementById('copyShareBtn').addEventListener('click', () => {
        const val = document.getElementById('shareLinkInput').value;
        navigator.clipboard?.writeText(val).catch(() => {});
        showToast('تم نسخ رابط الغرفة!');
      });

      // --- Language Toggle ---
      function applyLang() {
        const ar = state.lang === 'ar';
        document.documentElement.lang = ar ? 'ar' : 'en';
        document.documentElement.dir = ar ? 'rtl' : 'ltr';
        document.getElementById('langBtn').textContent = ar ? 'EN' : 'ع';
        document.querySelectorAll('[data-i18n]').forEach(el => {
          const k = el.dataset.i18n;
          if (I18N[state.lang][k]) el.textContent = I18N[state.lang][k];
        });
        applyPlanUI();
        updateTimerUI();
      }
      document.getElementById('langBtn').addEventListener('click', () => {
        state.lang = state.lang === 'ar' ? 'en' : 'ar';
        applyLang(); scheduleSave(); render();
      });

      // --- Focus / Presentation Mode ---
      function toggleFocus() {
        document.getElementById('app').classList.toggle('focus-mode');
        setTimeout(resizeCanvases, 30);
      }
      document.getElementById('focusBtn').addEventListener('click', toggleFocus);
      document.getElementById('exitFocusBtn').addEventListener('click', toggleFocus);

      // --- Zoom Controls ---
      document.getElementById('zoomInBtn').addEventListener('click', () => zoomAt(canvasStage.clientWidth / 2, canvasStage.clientHeight / 2, zoom * 1.15));
      document.getElementById('zoomOutBtn').addEventListener('click', () => zoomAt(canvasStage.clientWidth / 2, canvasStage.clientHeight / 2, zoom / 1.15));
      document.getElementById('zoomResetBtn').addEventListener('click', () => { zoom = 1; panX = 0; panY = 0; render(); });

      // --- Undo / Redo / Title ---
      document.getElementById('undoBtn').addEventListener('click', undo);
      document.getElementById('redoBtn').addEventListener('click', redo);
      document.getElementById('lessonTitle').addEventListener('input', e => { state.title = e.target.value; scheduleSave(); });

      // --- Modals Helpers ---
      function openModal(id) { closeModals(); document.getElementById(id).classList.add('open'); }
      function closeModals() { document.querySelectorAll('.modal-backdrop').forEach(m => m.classList.remove('open')); }
      document.querySelectorAll('.modal-close').forEach(b => b.addEventListener('click', closeModals));
      document.querySelectorAll('.modal-backdrop').forEach(m => m.addEventListener('click', e => { if (e.target === m) closeModals(); }));
      document.getElementById('shortcutsBtn').addEventListener('click', () => openModal('shortcutsModal'));

      // --- Keyboard Shortcuts ---
      window.addEventListener('keydown', e => {
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
        const k = e.key.toLowerCase();
        if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
        if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); redo(); return; }
        if (e.code === 'Space' && !isSpaceDown) {
          e.preventDefault();
          isSpaceDown = true;
          prevToolBeforeSpace = tool;
          setTool('pan');
          return;
        }
        if (k === 'escape') {
          closeModals(); closePopovers();
          document.getElementById('app').classList.remove('focus-mode');
          selectedId = null; render(); resizeCanvases();
          return;
        }
        if (k === 'delete' || k === 'backspace') {
          if (selectedId) {
            e.preventDefault();
            pushHistory();
            currentPage().objects = currentPage().objects.filter(o => o.id !== selectedId);
            selectedId = null; scheduleSave(); render();
          }
          return;
        }
        const map = { v: 'select', h: 'pan', p: 'pen', m: 'highlighter', l: 'laser', e: 'eraser', s: 'shape', t: 'text', n: 'sticky' };
        if (map[k]) { setTool(map[k]); return; }
        if (k === 'r') toggleRuler();
        else if (k === 'f') toggleFocus();
        else if (k === '+' || k === '=') zoomAt(canvasStage.clientWidth / 2, canvasStage.clientHeight / 2, zoom * 1.15);
        else if (k === '-') zoomAt(canvasStage.clientWidth / 2, canvasStage.clientHeight / 2, zoom / 1.15);
        else if (k === '0') { zoom = 1; panX = 0; panY = 0; render(); }
        else if (k === '?') openModal('shortcutsModal');
      });
      window.addEventListener('keyup', e => {
        if (e.code === 'Space' && isSpaceDown) {
          isSpaceDown = false;
          if (prevToolBeforeSpace) setTool(prevToolBeforeSpace);
          prevToolBeforeSpace = null;
        }
      });

      // --- Init ---
      loadState();
      document.getElementById('lessonTitle').value = state.title || 'درس جديد';
      applyLang();
      buildPalette();
      updateUndoRedoUI();
      updateTimerUI();
      window.addEventListener('resize', resizeCanvases);
      resizeCanvases();
    })();
