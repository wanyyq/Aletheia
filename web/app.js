(function () {
  "use strict"

  var cfg = window.ALETHEIA_CONFIG || {}
  var apiBase = String(cfg.apiBase || "").replace(/\/+$/, "")
  var gsap = window.gsap || null
  var reduceMotion =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  var app = document.getElementById("app")
  var SVG_NS = "http://www.w3.org/2000/svg"
  var SHAPES = ["circle", "square", "triangle", "diamond"]
  var TYPE_LABELS = { single: "单选题", multiple: "多选题", text: "填空题", textarea: "问答题" }

  var state = {
    survey: null,
    deviceId: "",
    answers: new Map(),
    otherTexts: new Map(),
    index: 0,
    pass: null,
    passExpiresAt: 0,
    progress: 0,
    submitting: false,
    verifySelected: [],
    verifying: false,
    challengeLoading: false,
  }

  function h(tag, attrs) {
    var node = document.createElement(tag)
    if (attrs) {
      for (var key in attrs) {
        if (!Object.prototype.hasOwnProperty.call(attrs, key)) continue
        var val = attrs[key]
        if (val === null || val === undefined || val === false) continue
        if (key === "class") node.className = val
        else if (key === "text") node.textContent = val
        else if (key === "value") node.value = val
        else if (val === true) node.setAttribute(key, "")
        else node.setAttribute(key, String(val))
      }
    }
    for (var i = 2; i < arguments.length; i++) {
      appendChild(node, arguments[i])
    }
    return node
  }

  function appendChild(node, child) {
    if (child === null || child === undefined || child === false) return
    if (Array.isArray(child)) {
      for (var i = 0; i < child.length; i++) appendChild(node, child[i])
    } else if (child instanceof Node) {
      node.appendChild(child)
    } else {
      node.appendChild(document.createTextNode(String(child)))
    }
  }

  function s(tag, attrs) {
    var node = document.createElementNS(SVG_NS, tag)
    if (attrs) {
      for (var key in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, key)) {
          node.setAttribute(key, String(attrs[key]))
        }
      }
    }
    return node
  }

  function isHexColor(value) {
    return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value)
  }

  function shapeSvg(shape, color) {
    var svg = s("svg", { viewBox: "0 0 48 48", "aria-hidden": "true", focusable: "false" })
    var fill = isHexColor(color) ? color : "#1cb0f6"
    if (shape === "circle") {
      svg.appendChild(s("circle", { cx: 24, cy: 24, r: 18, fill: fill }))
    } else if (shape === "square") {
      svg.appendChild(s("rect", { x: 6, y: 6, width: 36, height: 36, fill: fill }))
    } else if (shape === "triangle") {
      svg.appendChild(s("polygon", { points: "24,5 44,41 4,41", fill: fill }))
    } else if (shape === "diamond") {
      svg.appendChild(s("polygon", { points: "24,4 44,24 24,44 4,24", fill: fill }))
    } else {
      return null
    }
    return svg
  }

  function checkMarkSvg() {
    var svg = s("svg", { viewBox: "0 0 64 64", class: "success-svg", "aria-hidden": "true" })
    svg.appendChild(
      s("circle", {
        cx: 32,
        cy: 32,
        r: 27,
        fill: "none",
        stroke: "currentColor",
        "stroke-width": 5,
      })
    )
    svg.appendChild(
      s("path", {
        d: "M18 33.5 L28 43.5 L47 21",
        fill: "none",
        stroke: "currentColor",
        "stroke-width": 6,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      })
    )
    return svg
  }

  function brand(mini) {
    return h(
      "div",
      { class: "brand" + (mini ? " brand-mini" : "") },
      h("span", { class: "brand-mark", text: "A" }),
      h("span", { text: "Aletheia" })
    )
  }

  function screenWrap(card) {
    return h("div", { class: "screen" }, card)
  }

  function clearApp() {
    while (app.firstChild) app.removeChild(app.firstChild)
  }

  function animateIn(node, direction) {
    if (!gsap || reduceMotion) return
    var x = direction === "back" ? -26 : direction === "forward" ? 26 : 0
    var y = direction === "forward" || direction === "back" ? 0 : 16
    gsap.fromTo(
      node,
      { opacity: 0, x: x, y: y, scale: 0.992 },
      { opacity: 1, x: 0, y: 0, scale: 1, duration: 0.4, ease: "power3.out", clearProps: "transform" }
    )
  }

  function pop(node) {
    if (!gsap || reduceMotion || !node) return
    gsap.fromTo(
      node,
      { scale: 0.95 },
      { scale: 1, duration: 0.3, ease: "back.out(2.6)", clearProps: "transform" }
    )
  }

  function animateQuestionContent(card) {
    if (!gsap || reduceMotion) return
    var items = card.querySelectorAll(".q-meta, .q-title, .q-desc, .q-answer, .q-hint, .btn-row")
    if (!items.length) return
    gsap.fromTo(
      items,
      { opacity: 0, y: 14 },
      {
        opacity: 1,
        y: 0,
        duration: 0.34,
        ease: "power3.out",
        stagger: 0.05,
        delay: 0.06,
        clearProps: "opacity,transform",
      }
    )
  }

  function shake(node) {
    if (!gsap || reduceMotion || !node) return
    gsap.fromTo(
      node,
      { x: 0 },
      {
        keyframes: [{ x: -7 }, { x: 7 }, { x: -4 }, { x: 4 }, { x: 0 }],
        duration: 0.36,
        ease: "power1.inOut",
        clearProps: "transform",
      }
    )
  }

  function mount(node, direction) {
    clearApp()
    app.appendChild(node)
    animateIn(node, direction)
    try {
      window.scrollTo(0, 0)
    } catch (e) {
      // ignore
    }
  }

  var modalSeed = 0
  function openModal(options) {
    var opts = options || {}
    var actions =
      Array.isArray(opts.actions) && opts.actions.length > 0
        ? opts.actions
        : [{ label: "知道了", kind: "primary" }]
    var titleId = "aletheia-modal-title-" + ++modalSeed
    var card = h(
      "div",
      { class: "modal-card", role: "dialog", "aria-modal": "true", "aria-labelledby": titleId },
      h("div", {
        class: "modal-icon " + (opts.kind === "info" ? "modal-icon-info" : "modal-icon-warn"),
        text: opts.kind === "info" ? "i" : "!",
      }),
      h("h2", { class: "modal-title", id: titleId, text: opts.title || "提示" }),
      h("p", { class: "modal-message", text: opts.message || "" })
    )
    var actionsEl = h("div", { class: "modal-actions" })
    var overlay = h("div", { class: "modal-overlay" }, card)
    var previousFocus = document.activeElement
    var closed = false
    var focusButtons = []
    function onKey(e) {
      if (e.key === "Escape" && opts.dismissible !== false) {
        e.preventDefault()
        close()
        return
      }
      if (e.key === "Tab" && focusButtons.length > 0) {
        e.preventDefault()
        var idx = focusButtons.indexOf(document.activeElement)
        var nextIdx = e.shiftKey
          ? (idx <= 0 ? focusButtons.length : idx) - 1
          : (idx + 1) % focusButtons.length
        focusButtons[nextIdx].focus()
      }
    }
    function close() {
      if (closed) return
      closed = true
      document.removeEventListener("keydown", onKey)
      function remove() {
        if (overlay.parentNode) overlay.parentNode.removeChild(overlay)
        if (!document.querySelector(".modal-overlay")) document.body.classList.remove("modal-open")
        if (previousFocus && previousFocus.focus) {
          try {
            previousFocus.focus({ preventScroll: true })
          } catch (e) {
            // ignore
          }
        }
        if (typeof opts.onClose === "function") opts.onClose()
      }
      if (gsap && !reduceMotion) {
        gsap.to(card, { opacity: 0, y: 10, scale: 0.97, duration: 0.16, ease: "power1.in" })
        gsap.to(overlay, { opacity: 0, duration: 0.16, ease: "power1.in", onComplete: remove })
      } else {
        remove()
      }
    }
    actions.forEach(function (action) {
      var kindClass =
        action.kind === "secondary"
          ? "duo-btn-secondary"
          : action.kind === "green"
            ? "duo-btn-green"
            : "duo-btn-primary"
      var btn = h("button", {
        class: "duo-btn " + kindClass + " modal-btn",
        type: "button",
        text: action.label || "确定",
      })
      btn.addEventListener("click", function () {
        close()
        if (typeof action.onClick === "function") action.onClick()
      })
      actionsEl.appendChild(btn)
      focusButtons.push(btn)
    })
    card.appendChild(actionsEl)
    overlay.addEventListener("click", function (e) {
      if (e.target === overlay && opts.dismissible !== false) close()
    })
    document.addEventListener("keydown", onKey)
    document.body.appendChild(overlay)
    document.body.classList.add("modal-open")
    if (gsap && !reduceMotion) {
      gsap.fromTo(overlay, { opacity: 0 }, { opacity: 1, duration: 0.2, ease: "power2.out" })
      gsap.fromTo(
        card,
        { opacity: 0, y: 18, scale: 0.94 },
        { opacity: 1, y: 0, scale: 1, duration: 0.34, ease: "back.out(1.6)" }
      )
    }
    var focusIdx =
      typeof opts.focusIndex === "number" &&
      opts.focusIndex >= 0 &&
      opts.focusIndex < focusButtons.length
        ? opts.focusIndex
        : focusButtons.length - 1
    try {
      focusButtons[focusIdx].focus({ preventScroll: true })
    } catch (e) {
      try {
        focusButtons[focusIdx].focus()
      } catch (e2) {
        // ignore
      }
    }
    return { close: close }
  }

  function randomHex(bytes) {
    var arr = new Uint8Array(bytes)
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(arr)
    } else {
      for (var i = 0; i < bytes; i++) arr[i] = Math.floor(Math.random() * 256)
    }
    var out = ""
    for (var j = 0; j < arr.length; j++) out += arr[j].toString(16).padStart(2, "0")
    return out
  }

  function getDeviceId(surveyId) {
    var KEY = "aletheia_device_v2_" + surveyId
    var id = null
    try {
      id = localStorage.getItem(KEY)
    } catch (e) {
      id = null
    }
    if (!id || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) {
      id = randomHex(16)
      try {
        localStorage.setItem(KEY, id)
      } catch (e) {
        // storage unavailable, keep in memory
      }
    }
    return id
  }

  async function apiRequest(path, options) {
    var opts = options || {}
    var method = opts.method || "GET"
    var headers = {}
    var init = { method: method, headers: headers, mode: "cors", credentials: "omit", cache: "no-store" }
    if (opts.body !== undefined) {
      headers["Content-Type"] = "application/json"
      init.body = JSON.stringify(opts.body)
    }
    var controller = typeof AbortController !== "undefined" ? new AbortController() : null
    var timer = null
    if (controller) {
      init.signal = controller.signal
      timer = window.setTimeout(function () {
        controller.abort()
      }, 20000)
    }
    var res
    var data = null
    try {
      res = await fetch(apiBase + "/api/public" + path, init)
      var text = await res.text()
      if (text) data = JSON.parse(text)
    } catch (err) {
      var netErr = new Error(
        err && err.name === "AbortError" ? "请求超时，请检查网络后重试" : "网络连接失败，请检查网络后重试"
      )
      netErr.code = err && err.name === "AbortError" ? "TIMEOUT" : "NETWORK"
      throw netErr
    } finally {
      if (timer) window.clearTimeout(timer)
    }
    if (!res.ok) {
      var error = new Error((data && data.error) || "请求失败，请稍后重试")
      error.status = res.status
      error.code = (data && data.code) || "ERROR"
      error.data = data
      throw error
    }
    return data
  }

  function renderLoading(label) {
    var card = h(
      "div",
      { class: "card" },
      h(
        "div",
        { class: "loading-box" },
        h("span", { class: "spinner" }),
        h("span", { text: label || "正在加载问卷…" })
      )
    )
    mount(screenWrap(card), "none")
  }

  function renderSimpleNotice(title, message, kind, actionLabel, onAction) {
    var icon = kind === "info" ? "i" : "!"
    var card = h(
      "div",
      { class: "card card-center" },
      h("div", { class: "notice-icon " + (kind === "info" ? "notice-icon-info" : "notice-icon-warn"), text: icon }),
      h("h1", { class: "title title-center", text: title }),
      h("p", { class: "intro intro-center", text: message })
    )
    if (actionLabel && typeof onAction === "function") {
      var btn = h("button", { class: "duo-btn duo-btn-primary", type: "button", text: actionLabel })
      btn.addEventListener("click", onAction)
      card.appendChild(btn)
    }
    mount(screenWrap(card), "none")
  }

  function renderClosed(info) {
    var card = h(
      "div",
      { class: "card card-center" },
      h("div", { class: "notice-icon", text: "—" }),
      h("h1", { class: "title title-center", text: info.title || "问卷已结束" }),
      h("p", { class: "intro intro-center", text: info.message || "问卷已结束" }),
      info.outro ? h("p", { class: "intro intro-center", text: info.outro }) : null,
      h("div", { class: "done-note", text: "Aletheia · 感谢关注" })
    )
    mount(screenWrap(card), "none")
  }

  function normalizeQuestion(raw) {
    if (!raw || typeof raw !== "object") return null
    if (!TYPE_LABELS[raw.type]) return null
    var id = Number(raw.id)
    if (!Number.isInteger(id) || id <= 0) return null
    var title = typeof raw.title === "string" ? raw.title : ""
    if (!title.trim()) return null
    var description = typeof raw.description === "string" ? raw.description : ""
    var required = raw.required === true
    var placeholder = typeof raw.placeholder === "string" ? raw.placeholder : ""
    var maxSelections = null
    var options = []
    if (raw.type === "single" || raw.type === "multiple") {
      if (!Array.isArray(raw.options) || raw.options.length < 2) return null
      for (var i = 0; i < raw.options.length; i++) {
        var o = raw.options[i]
        if (!o || !Number.isInteger(Number(o.id)) || typeof o.label !== "string") return null
        options.push({ id: Number(o.id), label: o.label, allowInput: o.allowInput === true })
      }
      if (raw.type === "multiple" && Number.isInteger(raw.maxSelections) && raw.maxSelections >= 2) {
        maxSelections = raw.maxSelections
      }
    }
    var maxLength = raw.type === "textarea" ? 1000 : 200
    if (Number.isInteger(raw.maxLength) && raw.maxLength > 0 && raw.maxLength < maxLength) {
      maxLength = raw.maxLength
    }
    return {
      id: id,
      type: raw.type,
      title: title,
      description: description,
      required: required,
      placeholder: placeholder,
      maxSelections: maxSelections,
      options: options,
      maxLength: maxLength,
    }
  }

  function isEmptyAnswer(q, value) {
    if (q.type === "single") return value === null || value === undefined
    if (q.type === "multiple") return !Array.isArray(value) || value.length === 0
    return typeof value !== "string" || value.trim() === ""
  }

  function findOtherOption(q) {
    if (!q.options) return null
    for (var i = 0; i < q.options.length; i++) {
      if (q.options[i].allowInput) return q.options[i]
    }
    return null
  }

  function getOtherValidationError(q, value) {
    if (q.type !== "single" && q.type !== "multiple") return ""
    var otherOpt = findOtherOption(q)
    if (!otherOpt) return ""
    var selected =
      q.type === "single"
        ? value === otherOpt.id
        : Array.isArray(value) && value.indexOf(otherOpt.id) >= 0
    if (!selected) return ""
    var t = state.otherTexts.get(q.id)
    if (typeof t !== "string" || !t.trim()) return "请填写“其他”选项的具体内容。"
    if (t.trim().length > 200) return "“其他”内容不能超过 200 个字符。"
    return ""
  }

  function buildPayloadAnswers() {
    var out = []
    var qs = state.survey ? state.survey.questions : []
    for (var i = 0; i < qs.length; i++) {
      var q = qs[i]
      var val = state.answers.get(q.id)
      if (q.type === "single") {
        if (val !== null && val !== undefined) {
          var singleEntry = { questionId: q.id, optionIds: [val] }
          var singleOther = findOtherOption(q)
          if (singleOther && val === singleOther.id) {
            var singleText = state.otherTexts.get(q.id)
            singleEntry.otherText = typeof singleText === "string" ? singleText.trim() : ""
          }
          out.push(singleEntry)
        }
      } else if (q.type === "multiple") {
        if (Array.isArray(val) && val.length > 0) {
          var multiEntry = { questionId: q.id, optionIds: val.slice() }
          var multiOther = findOtherOption(q)
          if (multiOther && val.indexOf(multiOther.id) >= 0) {
            var multiText = state.otherTexts.get(q.id)
            multiEntry.otherText = typeof multiText === "string" ? multiText.trim() : ""
          }
          out.push(multiEntry)
        }
      } else {
        var text = typeof val === "string" ? val.trim() : ""
        if (text) out.push({ questionId: q.id, text: text })
      }
    }
    return out
  }

  function renderWelcome() {
    var survey = state.survey
    var card = h(
      "div",
      { class: "card" },
      brand(false),
      h("div", { class: "eyebrow", text: "问卷调查" }),
      h("h1", { class: "title", text: survey.title }),
      survey.intro ? h("p", { class: "intro", text: survey.intro }) : null,
      h(
        "div",
        { class: "meta-row" },
        h("span", { class: "meta-pill", text: "共 " + survey.questions.length + " 道题" }),
        h("span", { class: "meta-pill", text: "无需登录" }),
        h("span", { class: "meta-pill", text: "需完成验证" })
      ),
      h(
        "div",
        { class: "notice" },
        h("span", { class: "notice-dot" }),
        h("span", {
          text: "提交前需完成一次人机验证；仅保存用于防刷的匿名哈希，同一设备仅可提交一次，请如实作答。",
        })
      )
    )
    var startBtn = h("button", { class: "duo-btn duo-btn-green", type: "button", text: "开始答题" })
    startBtn.addEventListener("click", function () {
      renderVerify(false, "")
    })
    card.appendChild(startBtn)
    mount(screenWrap(card), "none")
  }

  function bufToHex(buffer) {
    var bytes = new Uint8Array(buffer)
    var out = ""
    for (var i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, "0")
    return out
  }

  async function solvePow(salt, difficulty, answerStr) {
    var diff = Math.max(1, Math.min(5, Number(difficulty) || 3))
    var prefix = new Array(diff + 1).join("0")
    var enc = new TextEncoder()
    var nonce = 0
    while (true) {
      var data = enc.encode(salt + ":" + answerStr + ":" + nonce)
      var digest = await window.crypto.subtle.digest("SHA-256", data)
      if (bufToHex(digest).slice(0, diff) === prefix) return String(nonce)
      nonce++
      if (nonce % 256 === 0) {
        await new Promise(function (resolve) {
          window.setTimeout(resolve, 0)
        })
      }
    }
  }

  function renderVerify(resume, noticeText) {
    state.verifySelected = []
    state.verifying = false
    state.challengeLoading = true
    var challenge = null
    var tileNodes = new Map()

    var imgWrap = h("div", { class: "verify-img-wrap" }, h("span", { class: "spinner" }))
    var tilesWrap = h("div", { class: "tiles" })
    var status = h("div", { class: "verify-status", "aria-live": "polite" })
    var successPanel = h("div", { class: "verify-success hidden" })
    var resetBtn = h("button", { class: "duo-btn duo-btn-secondary duo-btn-sm", type: "button", text: "重选" })
    var verifyActions = h("div", { class: "verify-actions" }, resetBtn)
    var card = h(
      "div",
      { class: "card" },
      brand(false),
      h("div", { class: "eyebrow", text: "人机验证" }),
      h("h2", { class: "title title-sm", text: "开始前，完成一个小验证" }),
      h("p", { class: "sub", text: "按图中从左到右的顺序，依次点击下方对应的图形（共 3 个）。" }),
      noticeText ? h("div", { class: "notice notice-warn", text: noticeText }) : null,
      imgWrap,
      tilesWrap,
      status,
      verifyActions,
      successPanel
    )

    function setStatus(text, kind) {
      status.className = "verify-status" + (kind === "error" ? " error" : "")
      status.textContent = ""
      if (kind === "loading") status.appendChild(h("span", { class: "spinner" }))
      status.appendChild(h("span", { text: text }))
    }

    function refreshTiles() {
      tileNodes.forEach(function (ref, id) {
        var pos = state.verifySelected.indexOf(id)
        var selected = pos >= 0
        ref.tile.classList.toggle("selected", selected)
        ref.tile.setAttribute("aria-pressed", selected ? "true" : "false")
        ref.tile.disabled = state.verifying || state.challengeLoading
        if (selected) ref.badge.textContent = String(pos + 1)
      })
      resetBtn.disabled =
        state.verifying || state.challengeLoading || state.verifySelected.length === 0
    }

    function updateStatus() {
      if (state.verifying || state.challengeLoading) return
      if (state.verifySelected.length === 0) {
        setStatus("请按图中从左到右的顺序依次点击 3 个图形")
      } else {
        setStatus("已选择 " + state.verifySelected.length + " / 3")
      }
    }

    function onTile(id) {
      if (!challenge || state.verifying || state.challengeLoading) return
      var pos = state.verifySelected.indexOf(id)
      if (pos >= 0) {
        state.verifySelected.splice(pos, 1)
        refreshTiles()
        updateStatus()
        return
      }
      if (state.verifySelected.length >= 3) return
      state.verifySelected.push(id)
      refreshTiles()
      updateStatus()
      var ref = tileNodes.get(id)
      if (ref) pop(ref.tile)
      if (state.verifySelected.length === 3) {
        void startVerify()
      }
    }

    function buildTiles(options) {
      tilesWrap.textContent = ""
      tileNodes.clear()
      options.forEach(function (opt, idx) {
        var id = String(opt.id)
        var badge = h("span", { class: "tile-badge" })
        var svg = shapeSvg(opt.shape, opt.color)
        if (!svg) return
        var tile = h(
          "button",
          {
            class: "tile",
            type: "button",
            "aria-label": "图形选项 " + (idx + 1),
            "aria-pressed": "false",
          },
          svg,
          badge
        )
        tile.addEventListener("click", function () {
          onTile(id)
        })
        tileNodes.set(id, { tile: tile, badge: badge })
        tilesWrap.appendChild(tile)
      })
      refreshTiles()
    }

    function showSuccess() {
      imgWrap.classList.add("hidden")
      tilesWrap.classList.add("hidden")
      status.classList.add("hidden")
      verifyActions.classList.add("hidden")
      successPanel.textContent = ""
      successPanel.appendChild(h("div", { class: "success-mark" }, checkMarkSvg()))
      successPanel.appendChild(h("div", { class: "success-title", text: "验证通过" }))
      successPanel.appendChild(
        h("p", { class: "sub", text: "你已完成人机验证，可以开始作答。" })
      )
      var goBtn = h("button", {
        class: "duo-btn duo-btn-green",
        type: "button",
        text: resume ? "继续答题" : "开始答题",
      })
      goBtn.addEventListener("click", function () {
        if (resume) {
          renderQuestion(state.index, "none")
        } else {
          state.index = 0
          state.progress = 0
          renderQuestion(0, "none")
        }
      })
      successPanel.appendChild(goBtn)
      successPanel.classList.remove("hidden")
      var mark = successPanel.querySelector(".success-mark")
      if (gsap && !reduceMotion) {
        gsap.fromTo(
          mark,
          { scale: 0.3, opacity: 0 },
          { scale: 1, opacity: 1, duration: 0.45, ease: "back.out(1.8)" }
        )
      }
    }

    async function startVerify() {
      if (!challenge || state.verifying) return
      state.verifying = true
      refreshTiles()
      setStatus("正在完成安全验证…", "loading")
      var ch = challenge
      var answer = state.verifySelected.slice()
      try {
        if (!window.crypto || !window.crypto.subtle) {
          var cryptoErr = new Error("当前环境不支持安全验证，请使用 HTTPS 打开本页面")
          cryptoErr.code = "NO_CRYPTO"
          throw cryptoErr
        }
        var nonce = await solvePow(ch.pow.salt, ch.pow.difficulty, answer.join(","))
        if (!app.contains(card)) return
        var data = await apiRequest(
          "/surveys/" + encodeURIComponent(state.survey.id) + "/verify",
          {
            method: "POST",
            body: {
              deviceId: state.deviceId,
              challengeId: ch.id,
              answer: answer,
              nonce: nonce,
            },
          }
        )
        if (!app.contains(card)) return
        if (!data || typeof data.pass !== "string" || data.pass.length < 20) {
          throw new Error("验证失败，请重试")
        }
        state.pass = data.pass
        state.passExpiresAt = Number(data.expiresAt) || 0
        state.verifying = false
        showSuccess()
      } catch (err) {
        if (!app.contains(card)) return
        state.verifying = false
        if (err && err.status === 404) {
          renderSimpleNotice("问卷不存在", "这份问卷不存在或尚未发布，请确认链接是否正确。", "warn")
          return
        }
        if (err && (err.status === 410 || err.code === "CLOSED")) {
          renderClosed({
            title: state.survey.title,
            message: (err && err.message) || "问卷已结束",
            outro: state.survey.outro || "",
          })
          return
        }
        if (err && (err.code === "CHALLENGE_EXPIRED" || err.code === "CHALLENGE_INVALID")) {
          setStatus(((err && err.message) || "验证已过期") + "，正在刷新…", "loading")
          window.setTimeout(function () {
            if (app.contains(card)) void loadChallenge()
          }, 700)
          return
        }
        state.verifySelected = []
        refreshTiles()
        updateStatus()
        openModal({
          title: "验证未通过",
          message: (err && err.message) || "请按图中顺序重新选择图形。",
          kind: "warn",
        })
      }
    }

    function handleLoadError(err) {
      if (!app.contains(card)) return
      state.challengeLoading = false
      if (err && err.status === 404) {
        renderSimpleNotice("问卷不存在", "这份问卷不存在或尚未发布，请确认链接是否正确。", "warn")
        return
      }
      if (err && (err.status === 410 || err.code === "CLOSED")) {
        renderClosed({
          title: state.survey.title,
          message: (err && err.message) || "问卷已结束",
          outro: state.survey.outro || "",
        })
        return
      }
      setStatus("等待重新获取验证", "loading")
      imgWrap.textContent = ""
      tilesWrap.textContent = ""
      openModal({
        title: "获取验证失败",
        message: (err && err.message) || "无法获取验证题目，请检查网络后重试。",
        kind: "warn",
        actions: [
          { label: "关闭", kind: "secondary" },
          {
            label: "重新获取",
            kind: "primary",
            onClick: function () {
              void loadChallenge()
            },
          },
        ],
      })
    }

    async function loadChallenge() {
      state.challengeLoading = true
      state.verifying = false
      state.verifySelected = []
      challenge = null
      tileNodes.clear()
      tilesWrap.textContent = ""
      imgWrap.textContent = ""
      imgWrap.appendChild(h("span", { class: "spinner" }))
      verifyActions.textContent = ""
      verifyActions.appendChild(resetBtn)
      successPanel.classList.add("hidden")
      imgWrap.classList.remove("hidden")
      tilesWrap.classList.remove("hidden")
      status.classList.remove("hidden")
      verifyActions.classList.remove("hidden")
      setStatus("正在获取验证题目…", "loading")
      try {
        var data = await apiRequest(
          "/surveys/" + encodeURIComponent(state.survey.id) + "/challenge",
          { method: "POST", body: { deviceId: state.deviceId } }
        )
        if (!app.contains(card)) return
        if (
          !data ||
          typeof data.challengeId !== "string" ||
          typeof data.image !== "string" ||
          data.image.indexOf("data:image/png;base64,") !== 0 ||
          !Array.isArray(data.options) ||
          data.options.length !== 6 ||
          !data.pow ||
          typeof data.pow.salt !== "string"
        ) {
          throw new Error("验证数据异常，请重试")
        }
        for (var i = 0; i < data.options.length; i++) {
          var opt = data.options[i]
          if (
            !opt ||
            typeof opt.id !== "string" ||
            !/^[a-f0-9]{8}$/.test(opt.id) ||
            SHAPES.indexOf(opt.shape) < 0 ||
            !isHexColor(opt.color)
          ) {
            throw new Error("验证数据异常，请重试")
          }
        }
        challenge = {
          id: data.challengeId,
          options: data.options,
          pow: { salt: data.pow.salt, difficulty: Number(data.pow.difficulty) || 3 },
        }
        state.challengeLoading = false
        var img = h("img", {
          class: "verify-img",
          alt: "验证图形：请按从左到右的顺序点击下方对应图形",
          draggable: "false",
        })
        img.src = data.image
        imgWrap.textContent = ""
        imgWrap.appendChild(img)
        buildTiles(data.options)
        updateStatus()
      } catch (err) {
        handleLoadError(err)
      }
    }

    resetBtn.addEventListener("click", function () {
      if (state.verifying || state.challengeLoading) return
      state.verifySelected = []
      refreshTiles()
      updateStatus()
    })

    refreshTiles()
    mount(screenWrap(card), "none")
    void loadChallenge()
  }

  function renderQuestion(index, direction, initialError) {
    if (!state.survey) return
    var questions = state.survey.questions
    var total = questions.length
    var safeIndex = Math.max(0, Math.min(total - 1, index))
    state.index = safeIndex
    if (!state.pass) {
      renderVerify(true, "请先完成人机验证后再继续作答（已填写的答案会保留）。")
      return
    }
    var q = questions[safeIndex]
    var value = state.answers.get(q.id)
    var isLast = safeIndex === total - 1

    var progressBar = h("div", { class: "progress-inner" })
    progressBar.style.width = (state.progress || 0) + "%"

    var focusEl = null
    function clearError() {}
    function showError(msg, target, focusTarget) {
      if (target && target !== card) shake(target)
      openModal({
        title: "请检查作答",
        message: msg,
        kind: "warn",
        onClose: function () {
          if (focusTarget && focusTarget.focus) {
            try {
              focusTarget.focus({ preventScroll: true })
            } catch (e) {
              // ignore
            }
          }
        },
      })
    }

    var answerArea = null
    var otherInput = null
    var otherBox = null
    var otherOptionId = null
    if (q.type === "single") {
      var radioGroup = h("div", { class: "options", role: "radiogroup", "aria-label": q.title })
      function refreshSingleOther() {
        if (!otherBox) return
        otherBox.classList.toggle("hidden", state.answers.get(q.id) !== otherOptionId)
      }
      q.options.forEach(function (opt, oi) {
        var selected = value === opt.id
        var btn = h(
          "button",
          {
            class: "opt" + (selected ? " selected" : ""),
            type: "button",
            role: "radio",
            "aria-checked": selected ? "true" : "false",
          },
          h("span", {
            class: "opt-mark opt-letter",
            "aria-hidden": "true",
            text: String.fromCharCode(65 + oi),
          }),
          h("span", { class: "opt-text", text: opt.label })
        )
        if (opt.allowInput) {
          otherOptionId = opt.id
          otherInput = h("input", {
            class: "duo-input opt-other-input",
            type: "text",
            maxlength: 200,
            placeholder: "请填写具体内容…",
            autocomplete: "off",
            "aria-label": q.title + " - 其他内容",
          })
          otherInput.value =
            typeof state.otherTexts.get(q.id) === "string" ? state.otherTexts.get(q.id) : ""
          otherInput.addEventListener("input", function () {
            state.otherTexts.set(q.id, otherInput.value)
            clearError()
          })
          otherBox = h("div", { class: "opt-other" }, otherInput)
          focusEl = otherInput
        }
        btn.addEventListener("click", function () {
          state.answers.set(q.id, opt.id)
          var nodes = radioGroup.querySelectorAll(".opt")
          for (var k = 0; k < nodes.length; k++) {
            var on = q.options[k].id === opt.id
            nodes[k].classList.toggle("selected", on)
            nodes[k].setAttribute("aria-checked", on ? "true" : "false")
          }
          refreshSingleOther()
          if (opt.allowInput && otherInput) {
            try {
              otherInput.focus()
            } catch (e) {
              // ignore
            }
          }
          pop(btn)
          clearError()
        })
        radioGroup.appendChild(btn)
        if (otherBox && opt.allowInput) radioGroup.appendChild(otherBox)
      })
      refreshSingleOther()
      answerArea = radioGroup
    } else if (q.type === "multiple") {
      var checkGroup = h("div", { class: "options", role: "group", "aria-label": q.title })
      var current = Array.isArray(value) ? value : []
      function refreshMultiOther() {
        if (!otherBox) return
        var arr = Array.isArray(state.answers.get(q.id)) ? state.answers.get(q.id) : []
        otherBox.classList.toggle("hidden", arr.indexOf(otherOptionId) < 0)
      }
      q.options.forEach(function (opt) {
        var selected = current.indexOf(opt.id) >= 0
        var btn = h(
          "button",
          {
            class: "opt" + (selected ? " selected" : ""),
            type: "button",
            role: "checkbox",
            "aria-checked": selected ? "true" : "false",
          },
          h("span", { class: "opt-mark" }),
          h("span", { class: "opt-text", text: opt.label })
        )
        if (opt.allowInput) {
          otherOptionId = opt.id
          otherInput = h("input", {
            class: "duo-input opt-other-input",
            type: "text",
            maxlength: 200,
            placeholder: "请填写具体内容…",
            autocomplete: "off",
            "aria-label": q.title + " - 其他内容",
          })
          otherInput.value =
            typeof state.otherTexts.get(q.id) === "string" ? state.otherTexts.get(q.id) : ""
          otherInput.addEventListener("input", function () {
            state.otherTexts.set(q.id, otherInput.value)
            clearError()
          })
          otherBox = h("div", { class: "opt-other" }, otherInput)
          focusEl = otherInput
        }
        btn.addEventListener("click", function () {
          var arr = Array.isArray(state.answers.get(q.id)) ? state.answers.get(q.id).slice() : []
          var pos = arr.indexOf(opt.id)
          if (pos >= 0) {
            arr.splice(pos, 1)
          } else {
            if (q.maxSelections && arr.length >= q.maxSelections) {
              showError("本题最多只能选择 " + q.maxSelections + " 项", btn)
              return
            }
            arr.push(opt.id)
          }
          state.answers.set(q.id, arr)
          var nodes = checkGroup.querySelectorAll(".opt")
          for (var k = 0; k < nodes.length; k++) {
            var on = arr.indexOf(q.options[k].id) >= 0
            nodes[k].classList.toggle("selected", on)
            nodes[k].setAttribute("aria-checked", on ? "true" : "false")
          }
          refreshMultiOther()
          if (pos < 0) {
            pop(btn)
            if (opt.allowInput && otherInput) {
              try {
                otherInput.focus()
              } catch (e) {
                // ignore
              }
            }
          }
          clearError()
        })
        checkGroup.appendChild(btn)
        if (otherBox && opt.allowInput) checkGroup.appendChild(otherBox)
      })
      refreshMultiOther()
      answerArea = checkGroup
    } else if (q.type === "text") {
      var input = h("input", {
        class: "duo-input",
        type: "text",
        maxlength: q.maxLength,
        placeholder: q.placeholder || "请输入你的回答",
        autocomplete: "off",
        "aria-label": q.title,
      })
      input.value = typeof value === "string" ? value : ""
      input.addEventListener("input", function () {
        state.answers.set(q.id, input.value)
        clearError()
      })
      focusEl = input
      answerArea = input
    } else {
      var ta = h("textarea", {
        class: "duo-input duo-textarea",
        maxlength: q.maxLength,
        rows: "4",
        placeholder: q.placeholder || "请输入你的回答",
        "aria-label": q.title,
      })
      ta.value = typeof value === "string" ? value : ""
      var counter = h("div", { class: "char-count", text: ta.value.length + " / " + q.maxLength })
      ta.addEventListener("input", function () {
        state.answers.set(q.id, ta.value)
        counter.textContent = ta.value.length + " / " + q.maxLength
        clearError()
      })
      focusEl = ta
      answerArea = h("div", {}, ta, counter)
    }

    var previous = safeIndex > 0
      ? h("button", { class: "duo-btn duo-btn-secondary", type: "button", text: "上一题" })
      : null
    var next = h("button", {
      class: "duo-btn " + (isLast ? "duo-btn-green" : "duo-btn-primary"),
      type: "button",
      text: isLast ? "提交问卷" : "下一题",
    })

    async function submit() {
      if (state.submitting) return
      var all = state.survey.questions
      for (var i = 0; i < all.length; i++) {
        var qq = all[i]
        if (qq.required && isEmptyAnswer(qq, state.answers.get(qq.id))) {
          renderQuestion(
            i,
            i < safeIndex ? "back" : "forward",
            "「" + qq.title + "」是必答题，请作答后再提交。"
          )
          return
        }
        var otherErr = getOtherValidationError(qq, state.answers.get(qq.id))
        if (otherErr) {
          renderQuestion(
            i,
            i < safeIndex ? "back" : "forward",
            "「" + qq.title + "」：" + otherErr
          )
          return
        }
      }
      if (!state.pass) {
        renderVerify(true, "验证已失效，请重新完成验证后提交（答案已保留）。")
        return
      }
      if (state.passExpiresAt && Date.now() >= state.passExpiresAt) {
        state.pass = null
        renderVerify(true, "验证已过期，请重新完成验证后提交（答案已保留）。")
        return
      }
      state.submitting = true
      next.disabled = true
      if (previous) previous.disabled = true
      next.textContent = "提交中…"
      var hpWebsite = card.querySelector('input[name="website"]')
      var hpEmail = card.querySelector('input[name="email"]')
      try {
        await apiRequest("/surveys/" + encodeURIComponent(state.survey.id) + "/submit", {
          method: "POST",
          body: {
            deviceId: state.deviceId,
            pass: state.pass,
            answers: buildPayloadAnswers(),
            website: hpWebsite ? hpWebsite.value : "",
            email: hpEmail ? hpEmail.value : "",
          },
        })
        if (!app.contains(card)) return
        state.submitting = false
        renderSuccess()
      } catch (err) {
        if (!app.contains(card)) return
        state.submitting = false
        next.disabled = false
        if (previous) previous.disabled = false
        next.textContent = "提交问卷"
        if (err && err.status === 404) {
          renderSimpleNotice("问卷不存在", "这份问卷不存在或链接已失效。", "warn")
          return
        }
        if (err && (err.status === 410 || err.code === "CLOSED")) {
          renderClosed({
            title: state.survey.title,
            message: (err && err.message) || "问卷已结束",
            outro: state.survey.outro || "",
          })
          return
        }
        if (err && err.code === "ALREADY_VOTED") {
          renderAlreadySubmitted()
          return
        }
        if (err && err.code === "IP_ALREADY_VOTED") {
          renderAlreadySubmitted("当前网络已提交过这份问卷，同一网络仅可提交一次。")
          return
        }
        if (err && (err.code === "PASS_INVALID" || err.status === 403)) {
          state.pass = null
          renderVerify(true, "验证已失效，请重新完成验证后提交（答案已保留）。")
          return
        }
        if (err && err.code === "TOO_FAST") {
          openModal({
            title: "作答速度过快",
            message: "请不要乱选或快速连续点击，请认真阅读题目后再提交。",
            kind: "warn",
          })
          return
        }
        if (err && err.code === "RATE_LIMITED") {
          openModal({
            title: "操作过于频繁",
            message: (err && err.message) || "请稍后再试。",
            kind: "warn",
          })
          return
        }
        openModal({
          title: err && err.code === "VALIDATION_ERROR" ? "请检查答案" : "提交失败",
          message: (err && err.message) || "提交失败，请稍后重试",
          kind: "warn",
        })
      }
    }

    next.addEventListener("click", function () {
      if (q.required && isEmptyAnswer(q, state.answers.get(q.id))) {
        showError("这道题是必答题，请作答后再继续。", answerArea || card, focusEl)
        return
      }
      var otherErr = getOtherValidationError(q, state.answers.get(q.id))
      if (otherErr) {
        showError(otherErr, otherInput || answerArea || card, otherInput || focusEl)
        return
      }
      clearError()
      if (!isLast) {
        renderQuestion(safeIndex + 1, "forward")
      } else {
        openModal({
          title: "确认提交问卷？",
          message: "提交后将无法修改答案，请确认所有作答已完成。",
          kind: "info",
          focusIndex: 0,
          actions: [
            { label: "再检查一下", kind: "secondary" },
            {
              label: "确认提交",
              kind: "green",
              onClick: function () {
                void submit()
              },
            },
          ],
        })
      }
    })
    if (previous) {
      previous.addEventListener("click", function () {
        if (!state.submitting) renderQuestion(safeIndex - 1, "back")
      })
    }

    var card = h(
      "div",
      { class: "card" },
      h(
        "div",
        { class: "top" },
        brand(true),
        h("div", { class: "count", text: "第 " + (safeIndex + 1) + " / " + total + " 题" })
      ),
      h("div", { class: "progress" }, progressBar),
      h(
        "div",
        { class: "q-meta" },
        h("span", { class: "tag", text: TYPE_LABELS[q.type] }),
        h("span", {
          class: "tag" + (q.required ? " tag-req" : ""),
          text: q.required ? "必答" : "选做",
        })
      ),
      h("h2", { class: "q-title", tabindex: "-1", text: q.title }),
      q.description ? h("p", { class: "q-desc", text: q.description }) : null,
      h("div", { class: "q-answer" }, answerArea),
      q.required ? null : h("div", { class: "q-hint", text: "选做题，可直接跳过。" }),
      h("div", { class: "btn-row" }, previous, next),
      h(
        "div",
        { class: "hp", "aria-hidden": "true" },
        h("input", { type: "text", name: "website", tabindex: "-1", autocomplete: "off" }),
        h("input", { type: "text", name: "email", tabindex: "-1", autocomplete: "off" })
      )
    )

    mount(screenWrap(card), direction)
    animateQuestionContent(card)
    var targetPct = Math.round(((safeIndex + 1) / total) * 100)
    if (gsap && !reduceMotion) {
      gsap.to(progressBar, { width: targetPct + "%", duration: 0.6, ease: "power3.out" })
    } else {
      progressBar.style.width = targetPct + "%"
    }
    state.progress = targetPct
    if (initialError) {
      showError(initialError, card, focusEl)
    }
  }

  function renderAlreadySubmitted(message) {
    var card = h(
      "div",
      { class: "card card-center" },
      h("div", { class: "success-mark success-mark-lg" }, checkMarkSvg()),
      h("h1", { class: "title title-center", text: "你已经提交过这份问卷" }),
      h("p", {
        class: "intro intro-center",
        text: message || "同一设备仅可提交一次。感谢你的参与！",
      }),
      state.survey && state.survey.outro
        ? h("p", { class: "intro intro-center", text: state.survey.outro })
        : null,
      h("div", { class: "done-note", text: "Aletheia · 感谢参与" })
    )
    mount(screenWrap(card), "none")
    var mark = card.querySelector(".success-mark")
    if (gsap && !reduceMotion) {
      gsap.fromTo(
        mark,
        { scale: 0.3, opacity: 0 },
        { scale: 1, opacity: 1, duration: 0.5, ease: "back.out(1.8)" }
      )
    }
  }

  function renderSuccess() {
    var card = h(
      "div",
      { class: "card card-center" },
      h("div", { class: "success-mark success-mark-lg" }, checkMarkSvg()),
      h("h1", { class: "title title-center", text: "提交成功" }),
      h("p", {
        class: "intro intro-center",
        text: (state.survey && state.survey.outro) || "感谢你的参与！你的回答已安全提交。",
      }),
      h("div", { class: "done-note", text: "你可以关闭此页面了" })
    )
    mount(screenWrap(card), "none")
    var mark = card.querySelector(".success-mark")
    if (gsap && !reduceMotion) {
      gsap.fromTo(
        mark,
        { scale: 0.3, opacity: 0 },
        { scale: 1, opacity: 1, duration: 0.5, ease: "back.out(1.8)" }
      )
    }
  }

  async function init() {
    state.deviceId = ""
    state.answers = new Map()
    state.otherTexts = new Map()
    state.index = 0
    state.pass = null
    state.passExpiresAt = 0
    state.progress = 0
    state.submitting = false
    var params
    try {
      params = new URLSearchParams(window.location.search)
    } catch (e) {
      params = null
    }
    var id = params ? params.get("id") : null
    if (!id || !/^[A-Za-z0-9_-]{6,32}$/.test(id)) {
      renderSimpleNotice("链接无效", "缺少有效的问卷编号，请确认链接完整后重试。", "warn")
      return
    }
    renderLoading()
    try {
      var data = await apiRequest("/surveys/" + encodeURIComponent(id))
      if (!data || typeof data !== "object") throw new Error("问卷数据异常")
      if (data.state === "closed") {
        renderClosed({
          title: data.title || "问卷已结束",
          message: data.message || "问卷已结束",
          outro: data.outro || "",
        })
        return
      }
      if (!Array.isArray(data.questions) || data.questions.length === 0) {
        renderSimpleNotice("问卷暂不可用", "这份问卷还没有题目，请联系发布者。", "warn")
        return
      }
      var normalized = []
      for (var i = 0; i < data.questions.length; i++) {
        var nq = normalizeQuestion(data.questions[i])
        if (!nq) {
          renderSimpleNotice("问卷暂不可用", "题目数据异常，请联系发布者。", "warn")
          return
        }
        normalized.push(nq)
      }
      state.survey = {
        id: String(data.id || id),
        title: String(data.title || "问卷调查"),
        intro: String(data.intro || ""),
        outro: String(data.outro || ""),
        questions: normalized,
      }
      state.deviceId = getDeviceId(state.survey.id)
      try {
        var statusData = await apiRequest(
          "/surveys/" +
            encodeURIComponent(state.survey.id) +
            "/status?deviceId=" +
            encodeURIComponent(state.deviceId)
        )
        if (statusData && statusData.submitted) {
          renderAlreadySubmitted()
          return
        }
      } catch (statusErr) {
        // status check failure should not block the survey
      }
      try {
        document.title = state.survey.title + " · Aletheia"
      } catch (e) {
        // ignore
      }
      renderWelcome()
    } catch (err) {
      if (err && (err.status === 404 || err.code === "NOT_FOUND")) {
        renderSimpleNotice("问卷不存在", "这份问卷不存在或尚未发布，请确认链接是否正确。", "warn")
        return
      }
      if (err && (err.status === 410 || err.code === "CLOSED")) {
        renderClosed({ title: "问卷已结束", message: (err && err.message) || "问卷已结束", outro: "" })
        return
      }
      renderSimpleNotice(
        "加载失败",
        (err && err.message) || "网络异常，请稍后重试",
        "warn",
        "重新加载",
        function () {
          void init()
        }
      )
    }
  }

  window.addEventListener("pageshow", function (event) {
    if (event.persisted) window.location.reload()
  })
  void init()
})()
