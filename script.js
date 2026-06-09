/**
 * 声音涂鸦 - 主脚本
 * 模块：BrowserSupport | AudioEngine | WaveformRenderer | SpectrumRenderer | SpectrumParticles
 *       SampleLibrary | SoundImprint | SoundHistory | TrailMapping | AudioGlow | VolumeRipple
 */

(function () {
  'use strict';

  var FFT_SIZE = 1024;

  /* --- 配色主题 --- */
  // 每个主题集中定义：强调色（CSS）、画布背景、波形色与发光、
  // 频谱渐变 hue 区间、笔迹色相基准。切换时统一应用并写入 localStorage。
  var THEME_STORAGE_KEY = 'soundDoodle.theme';
  var DEFAULT_THEME = 'neonGreen';

  var THEMES = {
    neonGreen: {
      id: 'neonGreen',
      label: '霓虹绿',
      accent: '#39ff14',
      accentDim: '#2bc410',
      accentGlow: 'rgba(57, 255, 20, 0.32)',
      accentInk: '#041004',
      canvasBg: '#050810',
      waveColor: '#39ff14',
      waveGlow: 'rgba(57, 255, 20, 0.28)',
      centerLine: 'rgba(57, 255, 20, 0.12)',
      spectrum: { hueStart: 10, hueEnd: 270 },
      trailHue: { hueBase: 0, hueRange: 280 }
    },
    oceanBlue: {
      id: 'oceanBlue',
      label: '海洋蓝',
      accent: '#00a8ff',
      accentDim: '#0077cc',
      accentGlow: 'rgba(0, 168, 255, 0.34)',
      accentInk: '#03121e',
      canvasBg: '#04080f',
      waveColor: '#4cc9f0',
      waveGlow: 'rgba(76, 201, 240, 0.30)',
      centerLine: 'rgba(76, 201, 240, 0.14)',
      spectrum: { hueStart: 185, hueEnd: 285 },
      trailHue: { hueBase: 185, hueRange: 100 }
    },
    sunsetOrange: {
      id: 'sunsetOrange',
      label: '日落橙',
      accent: '#ff6b35',
      accentDim: '#d8501f',
      accentGlow: 'rgba(255, 107, 53, 0.34)',
      accentInk: '#1d0a03',
      canvasBg: '#0f0805',
      waveColor: '#ff9f4a',
      waveGlow: 'rgba(255, 159, 74, 0.30)',
      centerLine: 'rgba(255, 159, 74, 0.14)',
      spectrum: { hueStart: 0, hueEnd: 45 },
      trailHue: { hueBase: 0, hueRange: 45 }
    }
  };

  var currentTheme = THEMES[DEFAULT_THEME];

  /* --- 浏览器兼容 --- */
  var BrowserSupport = {
    isSupported: false,

    check: function () {
      var ua = navigator.userAgent;
      var isEdge = ua.indexOf('Edg/') !== -1;
      var isChrome =
        ua.indexOf('Chrome/') !== -1 &&
        ua.indexOf('Edg/') === -1 &&
        ua.indexOf('OPR/') === -1;
      this.isSupported = isEdge || isChrome;
      return this.isSupported;
    },

    hasMediaDevices: function () {
      return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    }
  };

  /* --- 音频采集与分析 --- */
  var AudioEngine = {
    audioContext: null,
    analyser: null,
    mediaStream: null,
    sourceNode: null,
    timeBuffer: null,
    freqBuffer: null,
    isInitialized: false,

    init: function () {
      if (this.isInitialized) {
        return true;
      }

      var AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) {
        return false;
      }

      this.audioContext = new AudioCtx();
      this.analyser = this.audioContext.createAnalyser();
      this.analyser.fftSize = FFT_SIZE;
      this.analyser.smoothingTimeConstant = 0.65;

      this.timeBuffer = new Uint8Array(this.analyser.fftSize);
      this.freqBuffer = new Uint8Array(this.analyser.frequencyBinCount);

      this.sampleGain = this.audioContext.createGain();
      this.sampleGain.gain.value = 0.85;
      this.sampleGain.connect(this.audioContext.destination);

      this.isInitialized = true;
      return true;
    },

    requestMicrophone: function () {
      var self = this;

      if (!BrowserSupport.hasMediaDevices()) {
        return Promise.reject(new Error('当前浏览器不支持麦克风访问，请使用 Chrome 或 Edge'));
      }

      if (!this.isInitialized && !this.init()) {
        return Promise.reject(new Error('音频引擎初始化失败，请刷新页面重试'));
      }

      return navigator.mediaDevices
        .getUserMedia({ audio: true, video: false })
        .then(function (stream) {
          self.mediaStream = stream;
          self._connectSource();
          return self._resumeContext();
        });
    },

    _connectSource: function () {
      if (this.sourceNode) {
        try {
          this.sourceNode.disconnect();
        } catch (e) {}
      }
      this.sourceNode = this.audioContext.createMediaStreamSource(this.mediaStream);
      this.sourceNode.connect(this.analyser);
    },

    _resumeContext: function () {
      if (this.audioContext.state === 'suspended') {
        return this.audioContext.resume();
      }
      return Promise.resolve();
    },

    getErrorMessage: function (err) {
      var name = err && err.name ? err.name : '';

      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        return '麦克风授权失败，请在浏览器地址栏允许麦克风权限后重试';
      }
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        return '未检测到麦克风设备，请连接麦克风后重试';
      }
      if (name === 'NotReadableError' || name === 'TrackStartError') {
        return '麦克风被其他应用占用，请关闭占用程序后重试';
      }
      if (name === 'SecurityError') {
        return '安全限制导致无法访问麦克风，请使用 HTTPS 或 localhost 打开页面';
      }
      if (name === 'AbortError') {
        return '麦克风授权已取消，请重新点击「开始涂鸦」';
      }

      return (err && err.message) || '无法获取麦克风，请重试';
    },

    getTimeDomainData: function () {
      if (!this.analyser) {
        return this.timeBuffer;
      }
      this.analyser.getByteTimeDomainData(this.timeBuffer);
      return this.timeBuffer;
    },

    getFrequencyData: function () {
      if (!this.analyser) {
        return this.freqBuffer;
      }
      this.analyser.getByteFrequencyData(this.freqBuffer);
      return this.freqBuffer;
    },

    // 时域 RMS，归一化 0–1
    getAverageVolume: function (timeData) {
      var data = timeData || this.getTimeDomainData();
      if (!data || !data.length) {
        return 0;
      }

      var sum = 0;
      for (var i = 0; i < data.length; i++) {
        var sample = (data[i] - 128) / 128;
        sum += sample * sample;
      }
      return Math.sqrt(sum / data.length);
    },

    getDominantFrequency: function (freqData) {
      var data = freqData || this.getFrequencyData();
      if (!data || !data.length) {
        return { index: 0, hz: 0, magnitude: 0 };
      }

      var maxIdx = 0;
      var maxVal = 0;
      var i;
      var s = TrailMapping.freqSensitivity || 1;
      var len = data.length;

      for (i = 1; i < len; i++) {
        var val = data[i];
        if (s !== 1) {
          var norm = i / len;
          val = val * Math.pow(1 - norm, s - 1);
        }
        if (val > maxVal) {
          maxVal = val;
          maxIdx = i;
        }
      }

      if (!this.analyser) {
        return { index: maxIdx, hz: 0, magnitude: maxVal };
      }

      var sampleRate = this.audioContext ? this.audioContext.sampleRate : 44100;
      var hz = (maxIdx * sampleRate) / this.analyser.fftSize;

      return {
        index: maxIdx,
        hz: Math.round(hz),
        magnitude: maxVal
      };
    },

    dispose: function () {
      if (this.sourceNode) {
        try {
          this.sourceNode.disconnect();
        } catch (e) {}
        this.sourceNode = null;
      }

      if (this.mediaStream) {
        this.mediaStream.getTracks().forEach(function (track) {
          track.stop();
        });
        this.mediaStream = null;
      }

      if (this.audioContext) {
        var ctx = this.audioContext;
        this.audioContext = null;
        this.analyser = null;
        this.sampleGain = null;
        this.isInitialized = false;
        if (typeof SampleLibrary !== 'undefined') {
          SampleLibrary.onContextClosed();
        }
        ctx.close().catch(function () {});
      }
    }
  };

  /* --- 实时波形（示波器） --- */
  var WaveformRenderer = {
    COLOR: '#39ff14',
    GLOW: 'rgba(57, 255, 20, 0.28)',
    LINE_WIDTH: 2,
    SILENCE_THRESHOLD: 0.012,

    // region / options：options.glow=false 关闭发光；options.step 采样步长（叠印层用）
    draw: function (context, width, height, timeData, volume, region, options) {
      if (!timeData || !timeData.length || width <= 0 || height <= 0) {
        return;
      }

      options = options || {};
      var useGlow = options.glow !== false;
      var step = options.step || 1;

      var regionTop = region ? region.top : 0;
      var regionHeight = region ? region.height : height;
      var centerY = regionTop + regionHeight * 0.5;
      var ampScale = regionHeight * 0.42;
      var bufferLength = timeData.length;
      var sliceWidth = width / bufferLength;
      var isSilent = volume < this.SILENCE_THRESHOLD;

      context.strokeStyle = this.COLOR;
      context.lineWidth = this.LINE_WIDTH;
      context.lineJoin = 'round';
      context.lineCap = 'round';
      if (useGlow) {
        context.shadowColor = this.GLOW;
        context.shadowBlur = 8;
      }
      context.beginPath();

      if (isSilent) {
        context.moveTo(0, centerY);
        context.lineTo(width, centerY);
      } else {
        var i;
        for (i = 0; i < bufferLength; i += step) {
          var px = i * sliceWidth;
          var y = centerY + ((timeData[i] - 128) / 128) * ampScale;
          if (i === 0) {
            context.moveTo(px, y);
          } else {
            context.lineTo(px, y);
          }
        }
      }

      context.stroke();
      if (useGlow) {
        context.shadowBlur = 0;
      }
    }
  };

  /* --- 频谱柱状图（64 根，画布下方） --- */
  var SpectrumRenderer = {
    BAR_COUNT: 64,
    GROUP_SIZE: 8,
    GAP: 1,
    MAX_HEIGHT_RATIO: 0.92,
    HUE_START: 10,
    HUE_RANGE: 260,
    _gradients: null,
    _gradientKey: '',

    _ensureGradients: function (context, baseline, maxBarHeight) {
      var key = baseline.toFixed(1) + 'x' + maxBarHeight.toFixed(1) +
        '@' + this.HUE_START + '+' + this.HUE_RANGE;
      if (this._gradients && this._gradientKey === key) {
        return this._gradients;
      }

      var list = [];
      for (var i = 0; i < this.BAR_COUNT; i++) {
        var hue = this.HUE_START + (i / (this.BAR_COUNT - 1)) * this.HUE_RANGE;
        var g = context.createLinearGradient(0, baseline, 0, baseline - maxBarHeight);
        g.addColorStop(0, 'hsla(' + hue + ', 90%, 38%, 0.85)');
        g.addColorStop(1, 'hsla(' + hue + ', 95%, 62%, 0.95)');
        list.push(g);
      }
      this._gradients = list;
      this._gradientKey = key;
      return list;
    },

    draw: function (context, width, region, freqData) {
      if (!freqData || !freqData.length || width <= 0 || !region) {
        return;
      }

      var regionTop = region.top;
      var regionHeight = region.height;
      var baseline = regionTop + regionHeight;
      var maxBarHeight = regionHeight * this.MAX_HEIGHT_RATIO;
      var barCount = this.BAR_COUNT;
      var gap = this.GAP;
      var barWidth = (width - gap * (barCount - 1)) / barCount;

      if (barWidth <= 0) {
        return;
      }

      // 512 bins 每 8 点一组取平均 → 64 根柱
      var groupSize = this.GROUP_SIZE;
      if (groupSize * barCount > freqData.length) {
        groupSize = Math.floor(freqData.length / barCount) || 1;
      }

      context.fillStyle = 'rgba(8, 12, 20, 0.45)';
      context.fillRect(0, regionTop, width, regionHeight);

      var gradients = this._ensureGradients(context, baseline, maxBarHeight);

      for (var i = 0; i < barCount; i++) {
        var start = i * groupSize;
        var sum = 0;
        for (var j = 0; j < groupSize; j++) {
          sum += freqData[start + j] || 0;
        }
        var avg = sum / groupSize;
        var barHeight = (avg / 255) * maxBarHeight;

        if (barHeight < 1) {
          barHeight = avg > 0 ? 1 : 0;
        }

        context.fillStyle = gradients[i];
        context.fillRect(i * (barWidth + gap), baseline - barHeight, barWidth, barHeight);
      }
    },

    _smoothPeakX: null,

    // 与 draw 相同的分组逻辑，返回能量最大的频谱柱信息
    _getPeakBar: function (width, region, freqData) {
      var regionTop = region.top;
      var regionHeight = region.height;
      var baseline = regionTop + regionHeight;
      var maxBarHeight = regionHeight * this.MAX_HEIGHT_RATIO;
      var barCount = this.BAR_COUNT;
      var gap = this.GAP;
      var barWidth = (width - gap * (barCount - 1)) / barCount;

      if (barWidth <= 0 || !freqData || !freqData.length) {
        return null;
      }

      var groupSize = this.GROUP_SIZE;
      if (groupSize * barCount > freqData.length) {
        groupSize = Math.floor(freqData.length / barCount) || 1;
      }

      var peakBar = 0;
      var peakAvg = 0;
      var peakBarHeight = 0;

      for (var i = 0; i < barCount; i++) {
        var start = i * groupSize;
        var sum = 0;
        for (var j = 0; j < groupSize; j++) {
          sum += freqData[start + j] || 0;
        }
        var avg = sum / groupSize;
        var barHeight = (avg / 255) * maxBarHeight;
        if (barHeight < 1) {
          barHeight = avg > 0 ? 1 : 0;
        }
        if (avg > peakAvg) {
          peakAvg = avg;
          peakBar = i;
          peakBarHeight = barHeight;
        }
      }

      return {
        magnitude: peakAvg,
        x: peakBar * (barWidth + gap) + barWidth / 2,
        barTop: baseline - peakBarHeight
      };
    },

    // 白色竖线跟随当前峰值频谱柱，并向上延伸至波形区域
    drawPeakLine: function (context, width, region, freqData, extendTop) {
      var peak = this._getPeakBar(width, region, freqData);
      if (!peak || peak.magnitude < 2) {
        this._smoothPeakX = null;
        return;
      }

      if (this._smoothPeakX === null) {
        this._smoothPeakX = peak.x;
      } else {
        this._smoothPeakX += (peak.x - this._smoothPeakX) * 0.38;
      }

      var lineTop = (typeof extendTop === 'number')
        ? extendTop
        : region.top - region.height * 0.6;

      context.save();
      context.strokeStyle = 'rgba(255, 255, 255, 0.94)';
      context.lineWidth = 2;
      context.lineCap = 'round';
      context.beginPath();
      context.moveTo(this._smoothPeakX, peak.barTop);
      context.lineTo(this._smoothPeakX, lineTop);
      context.stroke();
      context.fillStyle = 'rgba(255, 255, 255, 0.95)';
      context.beginPath();
      context.arc(this._smoothPeakX, peak.barTop, 3, 0, Math.PI * 2);
      context.fill();
      context.restore();
    },

    displayMode: 'particles',

    drawVisualization: function (context, width, region, freqData, now) {
      if (this.displayMode === 'bars' || this.displayMode === 'both') {
        this.draw(context, width, region, freqData);
      }
      if (this.displayMode === 'particles' || this.displayMode === 'both') {
        SpectrumParticles.draw(context, width, region, freqData, now);
      }
    }
  };

  /* --- 频谱粒子（128 个，悬浮于画布下半部） --- */
  var SpectrumParticles = {
    COUNT: 128,
    TRAIL_MAX: 3,
    MIN_DRAW_ENERGY: 6,
    particles: null,

    _ensureParticles: function () {
      if (this.particles) {
        return;
      }
      this.particles = [];
      var i;
      for (i = 0; i < this.COUNT; i++) {
        this.particles.push({
          x: 0,
          displayY: 0,
          alpha: 0,
          energy: 0,
          flickerPhase: Math.random() * Math.PI * 2,
          trail: []
        });
      }
    },

    particleHue: function (index, count) {
      return 12 + (index / Math.max(count - 1, 1)) * 258;
    },

    draw: function (context, width, region, freqData, now) {
      if (!freqData || !freqData.length || width <= 0 || !region) {
        return;
      }

      this._ensureParticles();
      var count = this.COUNT;
      var groupSize = Math.floor(freqData.length / count) || 1;
      var regionTop = region.top;
      var regionHeight = region.height;
      var baseline = regionTop + regionHeight;
      var maxLift = regionHeight * 0.9;
      var i;
      var j;

      if (SpectrumRenderer.displayMode === 'particles') {
        context.fillStyle = 'rgba(8, 12, 20, 0.45)';
        context.fillRect(0, regionTop, width, regionHeight);
      }

      context.save();
      context.lineCap = 'round';

      for (i = 0; i < count; i++) {
        var p = this.particles[i];
        var start = i * groupSize;
        var sum = 0;
        for (j = 0; j < groupSize; j++) {
          sum += freqData[start + j] || 0;
        }
        var energy = sum / groupSize;
        var targetY = baseline - (energy / 255) * maxLift;

        p.x = ((i + 0.5) / count) * width;
        p.displayY += (targetY - p.displayY) * 0.32;
        p.energy = energy;

        var targetAlpha = energy / 255;
        p.alpha += (targetAlpha - p.alpha) * 0.2;
        if (energy < 3) {
          p.alpha *= 0.9;
        }
        p.flickerPhase += 0.07 + energy * 0.0015;

        if (energy >= this.MIN_DRAW_ENERGY) {
          p.trail.unshift({ x: p.x, y: p.displayY, a: p.alpha });
          if (p.trail.length > this.TRAIL_MAX) {
            p.trail.pop();
          }
        } else if (p.trail.length) {
          p.trail.length = 0;
        }

        if (p.alpha < 0.02 || energy < this.MIN_DRAW_ENERGY) {
          continue;
        }

        var hue = this.particleHue(i, count);
        var flicker = 0.72 + Math.sin(p.flickerPhase) * 0.28;

        if (p.trail.length > 1) {
          context.lineWidth = 1.5;
          for (j = 1; j < p.trail.length; j++) {
            var tp = p.trail[j];
            var trailAlpha = tp.a * (1 - j / p.trail.length) * 0.38 * flicker;
            if (trailAlpha < 0.03) {
              continue;
            }
            context.strokeStyle = 'hsla(' + hue + ',86%,58%,' + trailAlpha + ')';
            context.beginPath();
            context.moveTo(p.trail[j - 1].x, p.trail[j - 1].y);
            context.lineTo(tp.x, tp.y);
            context.stroke();
          }
        }

        var size = 1.8 + (energy / 255) * 4.2;
        var dotAlpha = Math.min(p.alpha * flicker, 0.96);
        var glowAlpha = dotAlpha * 0.28;
        context.fillStyle = 'hsla(' + hue + ',92%,62%,' + glowAlpha + ')';
        context.beginPath();
        context.arc(p.x, p.displayY, size * 2.2, 0, Math.PI * 2);
        context.fill();
        context.fillStyle = 'hsla(' + hue + ',92%,62%,' + dotAlpha + ')';
        context.beginPath();
        context.arc(p.x, p.displayY, size, 0, Math.PI * 2);
        context.fill();
      }

      context.restore();
    }
  };

  /* --- 音量涟漪（阈值 / 爆发触发，最多 8 个） --- */
  var VolumeRipple = {
    enabled: true,
    threshold: 0.14,
    burstDelta: 0.07,
    maxCount: 8,
    expandSpeed: 240,
    duration: 1.75,
    minInterval: 180,
    ripples: [],
    lastVolume: 0,
    lastSpawn: 0,

    reset: function () {
      this.ripples.length = 0;
      this.lastVolume = 0;
      this.lastSpawn = 0;
    },

    maybeTrigger: function (volume, freqIndex, now) {
      if (!this.enabled || state.width <= 0 || state.height <= 0) {
        this.lastVolume = volume;
        return;
      }

      var prevVolume = this.lastVolume;
      var crossThreshold = volume >= this.threshold && prevVolume < this.threshold;
      var burst = volume > 0.04 && (volume - prevVolume) >= this.burstDelta;
      this.lastVolume = volume;

      if ((!crossThreshold && !burst) || now - this.lastSpawn < this.minInterval) {
        return;
      }

      if (this.ripples.length >= this.maxCount) {
        this.ripples.shift();
      }

      var layout = getLayout(state.width, state.height);
      var w = state.width;
      var x = w * 0.5 + (Math.random() - 0.5) * w * 0.14;
      var y = layout.waveTop + layout.waveHeight * (0.4 + Math.random() * 0.2);
      var hue = hueFromFreqIndex(freqIndex, TrailMapping.hueRange);

      this.ripples.push({
        x: x,
        y: y,
        hue: hue,
        bornAt: now,
        strength: Math.min(Math.max(volume, 0.08), 1)
      });
      this.lastSpawn = now;
    },

    draw: function (context, now) {
      if (!this.ripples.length) {
        return;
      }

      var self = this;
      var kept = [];
      var r;
      var i;

      context.save();
      context.lineCap = 'round';

      for (i = 0; i < this.ripples.length; i++) {
        r = this.ripples[i];
        var age = (now - r.bornAt) / 1000;
        if (age > self.duration) {
          continue;
        }

        var progress = age / self.duration;
        var radius = age * self.expandSpeed * (0.65 + r.strength * 0.55);
        var alpha = (1 - progress) * (0.5 + r.strength * 0.4);

        context.strokeStyle = 'hsla(' + r.hue + ',88%,62%,' + alpha + ')';
        context.lineWidth = 1.5 + r.strength * 2.5;
        context.beginPath();
        context.arc(r.x, r.y, radius, 0, Math.PI * 2);
        context.stroke();

        if (progress < 0.5) {
          var innerAlpha = alpha * 0.35 * (1 - progress / 0.5);
          context.strokeStyle = 'hsla(' + r.hue + ',92%,68%,' + innerAlpha + ')';
          context.lineWidth = 1;
          context.beginPath();
          context.arc(r.x, r.y, radius * 0.62, 0, Math.PI * 2);
          context.stroke();
        }
        kept.push(r);
      }

      context.restore();
      this.ripples = kept;
    }
  };

  /* --- DOM 与状态 --- */
  var mainCanvas = document.getElementById('mainCanvas');
  var canvasShell = document.getElementById('canvasShell');
  var pageLoader = document.getElementById('pageLoader');
  var canvasGuide = document.getElementById('canvasGuide');
  var browserCompat = document.getElementById('browserCompat');
  var statusBar = document.getElementById('statusBar');

  var btnStart = document.getElementById('btnStart');
  var btnStop = document.getElementById('btnStop');
  var btnClear = document.getElementById('btnClear');
  var btnSave = document.getElementById('btnSave');
  var themeSelect = document.getElementById('themeSelect');

  var btnRecord = document.getElementById('btnRecord');
  var btnPlay = document.getElementById('btnPlay');
  var btnSaveRec = document.getElementById('btnSaveRec');
  var btnLoadRec = document.getElementById('btnLoadRec');
  var recFileInput = document.getElementById('recFileInput');
  var statusBadge = document.getElementById('statusBadge');

  var soundPanel = document.getElementById('soundPanel');
  var soundToggle = document.getElementById('soundToggle');
  var imprintEnabled = document.getElementById('imprintEnabled');
  var imprintThreshold = document.getElementById('imprintThreshold');
  var imprintThresholdValue = document.getElementById('imprintThresholdValue');
  var imprintShape = document.getElementById('imprintShape');
  var historyIntensity = document.getElementById('historyIntensity');
  var historyIntensityValue = document.getElementById('historyIntensityValue');
  var trailWidthCoeff = document.getElementById('trailWidthCoeff');
  var trailWidthCoeffValue = document.getElementById('trailWidthCoeffValue');
  var trailHueRange = document.getElementById('trailHueRange');
  var trailHueRangeValue = document.getElementById('trailHueRangeValue');
  var freqSensitivity = document.getElementById('freqSensitivity');
  var freqSensitivityValue = document.getElementById('freqSensitivityValue');
  var rippleEnabled = document.getElementById('rippleEnabled');
  var rippleThreshold = document.getElementById('rippleThreshold');
  var rippleThresholdValue = document.getElementById('rippleThresholdValue');
  var rippleBurst = document.getElementById('rippleBurst');
  var rippleBurstValue = document.getElementById('rippleBurstValue');
  var spectrumMode = document.getElementById('spectrumMode');

  var samplePanel = document.getElementById('samplePanel');
  var sampleToggle = document.getElementById('sampleToggle');
  var sampleSlotsEl = document.getElementById('sampleSlots');
  var samplePadBar = document.getElementById('samplePadBar');
  var sampleFileInput = document.getElementById('sampleFileInput');
  var sampleVizDrive = document.getElementById('sampleVizDrive');
  var sampleVizDriveValue = document.getElementById('sampleVizDriveValue');

  var ctx = mainCanvas.getContext('2d');
  var loopId = null;

  // 离屏画布：轨迹持久保存；声纹历史层；背景缓存
  var trailCanvas = document.createElement('canvas');
  var trailCtx = trailCanvas.getContext('2d');
  var soundHistoryCanvas = document.createElement('canvas');
  var soundHistoryCtx = soundHistoryCanvas.getContext('2d');
  var bgCanvas = document.createElement('canvas');
  var bgCtx = bgCanvas.getContext('2d');

  // 停止涂鸦后仍可用于保存 PNG 的最近一次声波快照
  var lastVizSnapshot = {
    hasData: false,
    volume: 0,
    timeBuf: null,
    freqBuf: null
  };

  var soundStampCounter = 0;
  var soundHistoryCounter = 0;
  var IMPRINT_MIN_INTERVAL = 12; // 约 0.2s @60fps，防止连续触发过密
  var SOUND_HISTORY_INTERVAL = 48; // 约 0.8s @60fps，降低叠印频率以减轻卡顿

  var lastFrameAudio = {
    volume: 0,
    freqIndex: 0
  };

  var audioGlowCache = {
    key: '',
    gradient: null,
    tint: ''
  };

  /* --- 声纹历史层（波形/频谱半透明叠印） --- */
  var SoundHistory = {
    intensity: 0.07 // 单次叠印透明度，0 表示关闭
  };

  /* --- 动态笔迹映射（音量→线宽、频率→色相） --- */
  var TrailMapping = {
    widthCoeff: 1.0,
    hueRange: 280,
    freqSensitivity: 1.0
  };

  /* --- 音频驱动背景光晕（音量→亮度，主频→色相） --- */
  var AudioGlow = {
    hue: 215,
    intensity: 0,
    smooth: 0.14
  };

  /* --- 声音印记（音量超阈值时留下永久几何图形） --- */
  var SoundImprint = {
    enabled: false,
    threshold: 0.12,
    shape: 'circle'
  };

  var trail = {
    drawing: false,
    hasDragged: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    startTime: 0
  };

  var TRAIL_JITTER = 5;
  var DRAG_THRESHOLD = 5;

  var state = {
    micAuthorized: false,
    isRunning: false,
    isRequesting: false,
    width: 0,
    height: 0
  };

  /* --- UI --- */
  function setStatus(message, type) {
    statusBar.textContent = message;
    statusBar.className = 'status-bar';
    if (type) {
      statusBar.classList.add('is-' + type);
    }
  }

  function updateButtonStates() {
    var supported = BrowserSupport.isSupported;
    var authorized = state.micAuthorized;
    var running = state.isRunning;
    var busy = state.isRequesting;
    var recording = Recorder.recording;
    var playing = Playback.active;
    var hasRec = !!(Recorder.data && Recorder.data.frames);

    btnStart.disabled = !supported || busy || running || recording || playing;
    btnStop.disabled = !supported || !authorized || !running || busy || recording || playing;
    btnClear.disabled = !supported || busy || playing;
    btnSave.disabled = !supported || busy || playing;

    if (btnRecord) {
      btnRecord.disabled = !supported || busy || playing;
    }
    if (btnPlay) {
      // 回放进行中保持可用以便随时停止
      btnPlay.disabled = playing ? false : (!supported || busy || recording || !hasRec);
    }
    if (btnSaveRec) {
      btnSaveRec.disabled = busy || recording || playing || !hasRec;
    }
    if (btnLoadRec) {
      btnLoadRec.disabled = busy || recording || playing;
    }
  }

  function initBrowserCompat() {
    BrowserSupport.check();

    if (BrowserSupport.isSupported) {
      browserCompat.textContent = '当前浏览器受支持 · 推荐使用 Chrome / Edge 最新版';
      browserCompat.classList.remove('is-unsupported');
    } else {
      browserCompat.textContent = '当前浏览器不受支持，请使用 Chrome 或 Edge 最新版本打开';
      browserCompat.classList.add('is-unsupported');
      setStatus('浏览器不兼容：请使用 Chrome 或 Edge 打开本页面', 'error');
    }

    updateButtonStates();
  }

  /* --- 配色主题应用 --- */

  function readStoredTheme() {
    try {
      var saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved && THEMES[saved]) {
        return saved;
      }
    } catch (e) {}
    return DEFAULT_THEME;
  }

  // 统一应用主题：CSS 变量 + 渲染器配色 + 重绘画布；persist=false 用于初始化时不重复写入
  function applyTheme(themeId, persist) {
    var theme = THEMES[themeId] || THEMES[DEFAULT_THEME];
    currentTheme = theme;

    var root = document.documentElement;
    root.style.setProperty('--color-accent', theme.accent);
    root.style.setProperty('--color-accent-dim', theme.accentDim);
    root.style.setProperty('--color-accent-glow', theme.accentGlow);
    root.style.setProperty('--color-accent-ink', theme.accentInk);
    root.style.setProperty('--color-bg-canvas', theme.canvasBg);

    WaveformRenderer.COLOR = theme.waveColor;
    WaveformRenderer.GLOW = theme.waveGlow;

    SpectrumRenderer.HUE_START = theme.spectrum.hueStart;
    SpectrumRenderer.HUE_RANGE = theme.spectrum.hueEnd - theme.spectrum.hueStart;
    SpectrumRenderer._gradients = null;
    SpectrumRenderer._gradientKey = '';
    audioGlowCache.key = '';

    if (themeSelect && themeSelect.value !== theme.id) {
      themeSelect.value = theme.id;
    }

    if (persist !== false) {
      try {
        localStorage.setItem(THEME_STORAGE_KEY, theme.id);
      } catch (e) {}
    }

    // 重绘背景缓存与当前帧，让切换实时生效（即使未在运行也保留已绘轨迹）
    if (state.width > 0 && state.height > 0) {
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      rebuildBackground(dpr);
      if (state.isRunning) {
        renderFrame();
      } else {
        drawCanvasBackground();
      }
    }
  }

  function setupTheme() {
    applyTheme(readStoredTheme(), false);

    if (themeSelect) {
      themeSelect.addEventListener('change', function () {
        applyTheme(themeSelect.value, true);
        setStatus('已切换配色主题：' + currentTheme.label, 'success');
      });
    }
  }

  /* --- Canvas 渲染 --- */

  // 波形占上部，频谱占底部约 32%
  function getLayout(w, h) {
    var spectrumHeight = Math.max(h * 0.32, 60);
    if (spectrumHeight > h * 0.5) {
      spectrumHeight = h * 0.5;
    }
    var spectrumTop = h - spectrumHeight;
    return {
      waveTop: 0,
      waveHeight: spectrumTop,
      spectrumTop: spectrumTop,
      spectrumHeight: spectrumHeight
    };
  }

  function resizeCanvas() {
    var rect = canvasShell.getBoundingClientRect();
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var oldW = state.width;
    var oldH = state.height;

    var preserved = null;
    var preservedSound = null;
    if (trailCanvas.width > 0 && trailCanvas.height > 0) {
      preserved = document.createElement('canvas');
      preserved.width = trailCanvas.width;
      preserved.height = trailCanvas.height;
      preserved.getContext('2d').drawImage(trailCanvas, 0, 0);
    }
    if (soundHistoryCanvas.width > 0 && soundHistoryCanvas.height > 0) {
      preservedSound = document.createElement('canvas');
      preservedSound.width = soundHistoryCanvas.width;
      preservedSound.height = soundHistoryCanvas.height;
      preservedSound.getContext('2d').drawImage(soundHistoryCanvas, 0, 0);
    }

    state.width = Math.floor(rect.width);
    state.height = Math.floor(rect.height);

    mainCanvas.width = Math.floor(state.width * dpr);
    mainCanvas.height = Math.floor(state.height * dpr);
    mainCanvas.style.width = state.width + 'px';
    mainCanvas.style.height = state.height + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    trailCanvas.width = Math.floor(state.width * dpr);
    trailCanvas.height = Math.floor(state.height * dpr);
    trailCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    trailCtx.lineCap = 'round';
    trailCtx.lineJoin = 'round';

    soundHistoryCanvas.width = Math.floor(state.width * dpr);
    soundHistoryCanvas.height = Math.floor(state.height * dpr);
    soundHistoryCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    var sizeChanged = oldW !== state.width || oldH !== state.height;
    if (preserved && oldW > 0 && oldH > 0) {
      trailCtx.drawImage(preserved, 0, 0, state.width, state.height);
    }
    if (preservedSound && oldW > 0 && oldH > 0) {
      soundHistoryCtx.drawImage(preservedSound, 0, 0, state.width, state.height);
    }

    rebuildBackground(dpr);
    renderFrame();

    if (sizeChanged && preserved) {
      setStatus('窗口尺寸已变化，轨迹已按比例缩放重绘', '');
    }
  }

  function rebuildBackground(dpr) {
    var w = state.width;
    var h = state.height;
    if (w <= 0 || h <= 0) {
      return;
    }

    bgCanvas.width = Math.floor(w * dpr);
    bgCanvas.height = Math.floor(h * dpr);
    bgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    var layout = getLayout(w, h);
    var waveCenter = layout.waveTop + layout.waveHeight * 0.5;

    bgCtx.fillStyle = currentTheme.canvasBg;
    bgCtx.fillRect(0, 0, w, h);

    bgCtx.strokeStyle = 'rgba(255, 255, 255, 0.03)';
    bgCtx.lineWidth = 1;
    var step = 40;
    var x;
    var y;
    for (x = step; x < w; x += step) {
      bgCtx.beginPath();
      bgCtx.moveTo(x, 0);
      bgCtx.lineTo(x, h);
      bgCtx.stroke();
    }
    for (y = step; y < h; y += step) {
      bgCtx.beginPath();
      bgCtx.moveTo(0, y);
      bgCtx.lineTo(w, y);
      bgCtx.stroke();
    }

    bgCtx.strokeStyle = currentTheme.centerLine;
    bgCtx.beginPath();
    bgCtx.moveTo(0, waveCenter);
    bgCtx.lineTo(w, waveCenter);
    bgCtx.stroke();

    bgCtx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    bgCtx.beginPath();
    bgCtx.moveTo(0, layout.spectrumTop);
    bgCtx.lineTo(w, layout.spectrumTop);
    bgCtx.stroke();
  }

  function drawAudioGlow(context, w, h) {
    if (w <= 0 || h <= 0 || AudioGlow.intensity < 0.004) {
      return;
    }

    var layout = getLayout(w, h);
    var cx = w * 0.5;
    var cy = layout.waveTop + layout.waveHeight * 0.48;
    var radius = Math.max(w, h) * 0.78;
    var alpha = AudioGlow.intensity;
    var hue = Math.round(AudioGlow.hue);
    var cacheKey = hue + '|' + alpha.toFixed(2) + '|' + w + 'x' + h;

    if (audioGlowCache.key !== cacheKey) {
      audioGlowCache.key = cacheKey;
      var radial = context.createRadialGradient(cx, cy, radius * 0.04, cx, cy, radius);
      radial.addColorStop(0, 'hsla(' + hue + ',78%,58%,' + (alpha * 0.28) + ')');
      radial.addColorStop(0.38, 'hsla(' + hue + ',70%,42%,' + (alpha * 0.14) + ')');
      radial.addColorStop(0.72, 'hsla(' + hue + ',62%,28%,' + (alpha * 0.05) + ')');
      radial.addColorStop(1, 'hsla(' + hue + ',55%,14%,0)');
      audioGlowCache.gradient = radial;
      audioGlowCache.tint = 'hsla(' + hue + ',48%,52%,' + (alpha * 0.07) + ')';
    }

    context.fillStyle = audioGlowCache.gradient;
    context.fillRect(0, 0, w, h);
    context.fillStyle = audioGlowCache.tint;
    context.fillRect(0, 0, w, h);
  }

  function drawCanvasBackground() {
    var w = state.width;
    var h = state.height;
    if (w <= 0 || h <= 0) {
      return;
    }

    if (bgCanvas.width > 0) {
      ctx.drawImage(bgCanvas, 0, 0, w, h);
    }
    drawAudioGlow(ctx, w, h);
    if (soundHistoryCanvas.width > 0 && soundHistoryCanvas.height > 0) {
      ctx.drawImage(soundHistoryCanvas, 0, 0, w, h);
    }
    if (trailCanvas.width > 0 && trailCanvas.height > 0) {
      ctx.drawImage(trailCanvas, 0, 0, w, h);
    }
  }

  function isAudioVizActive() {
    return state.isRunning || SampleLibrary.activePlaybackCount > 0;
  }

  // 绘制顺序：背景光晕 → 声纹/轨迹 → 涟漪 → 波形 → 频谱
  function renderFrame(now) {
    now = now || performance.now();
    var volume = 0;
    var timeData;
    var freqData;
    var freqIndex = 0;

    if (isAudioVizActive() && AudioEngine.isInitialized) {
      timeData = AudioEngine.getTimeDomainData();
      freqData = AudioEngine.getFrequencyData();
      volume = AudioEngine.getAverageVolume(timeData);
      freqIndex = AudioEngine.getDominantFrequency(freqData).index;
      updateAudioGlow(volume, freqIndex);
      VolumeRipple.maybeTrigger(volume, freqIndex, now);
    } else {
      updateAudioGlow(0, 0);
      VolumeRipple.lastVolume = 0;
    }

    lastFrameAudio.volume = volume;
    lastFrameAudio.freqIndex = freqIndex;

    drawCanvasBackground();

    if (VolumeRipple.ripples.length) {
      VolumeRipple.draw(ctx, now);
    }

    if (isAudioVizActive() && AudioEngine.isInitialized) {
      var layout = getLayout(state.width, state.height);

      WaveformRenderer.draw(ctx, state.width, state.height, timeData, volume, {
        top: layout.waveTop,
        height: layout.waveHeight
      });

      var spectrumRegion = {
        top: layout.spectrumTop,
        height: layout.spectrumHeight
      };
      SpectrumRenderer.drawVisualization(ctx, state.width, spectrumRegion, freqData, now);
      SpectrumRenderer.drawPeakLine(
        ctx,
        state.width,
        spectrumRegion,
        freqData,
        layout.waveTop + layout.waveHeight * 0.22
      );
      updateLastVizSnapshot(timeData, freqData, volume);
      maybeStampSoundHistory(timeData, freqData, volume);
      maybeSpawnSoundImprint(volume, freqIndex);
    }

    return volume;
  }

  /* --- 录制 / 回放 --- */

  // 录制器：只记录轻量事件流（每帧音量/主频/拖动坐标），不存原始音频
  var Recorder = {
    recording: false,
    startTime: 0,
    frames: [],
    data: null,

    start: function () {
      this.frames = [];
      this.startTime = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      this.recording = true;
    },

    // 每帧调用一次；dragging 为真时附带当前指针坐标
    captureFrame: function (now, vol, freqIndex, dragging, x, y) {
      var f = {
        t: Math.round(now - this.startTime),
        v: Math.round(vol * 1000) / 1000,
        h: freqIndex | 0
      };
      if (dragging) {
        f.d = 1;
        f.x = Math.round(x * 10) / 10;
        f.y = Math.round(y * 10) / 10;
      }
      this.frames.push(f);
    },

    finalize: function () {
      this.recording = false;
      var lastFrame = this.frames.length ? this.frames[this.frames.length - 1].t : 0;
      this.data = {
        type: 'sound-doodle-recording',
        version: 1,
        createdAt: new Date().toISOString(),
        baseWidth: state.width,
        baseHeight: state.height,
        theme: currentTheme.id,
        duration: lastFrame,
        frames: this.frames
      };
      return this.data;
    }
  };

  // 用记录的音量 + 主频索引合成时域波形（供 WaveformRenderer 绘制）
  function synthesizeWaveform(buffer, vol, freqIndex, phase) {
    var n = buffer.length;
    if (vol < WaveformRenderer.SILENCE_THRESHOLD) {
      for (var k = 0; k < n; k++) {
        buffer[k] = 128;
      }
      return buffer;
    }
    var binCount = n / 2;
    var ratio = binCount > 0 ? (freqIndex || 0) / binCount : 0;
    var cycles = 1.5 + ratio * 36; // 主频越高，波形越密
    var amp = Math.min(vol, 1) * 118;
    for (var i = 0; i < n; i++) {
      var theta = (i / n) * Math.PI * 2 * cycles + phase;
      var s = Math.sin(theta) + 0.35 * Math.sin(theta * 2 + 0.6);
      var value = 128 + s * amp * 0.7;
      if (value < 0) {
        value = 0;
      } else if (value > 255) {
        value = 255;
      }
      buffer[i] = value;
    }
    return buffer;
  }

  // 合成频谱：在主频索引处生成高斯凸起 + 低频能量 + 轻噪声
  function synthesizeSpectrum(buffer, vol, freqIndex) {
    var n = buffer.length;
    var center = freqIndex || 0;
    var peak = Math.min(vol, 1) * 255;
    var sigma = 16;
    var twoSigma2 = 2 * sigma * sigma;
    for (var i = 0; i < n; i++) {
      var d = i - center;
      var bump = peak * Math.exp(-(d * d) / twoSigma2);
      var broad = peak * 0.22 * Math.exp(-i / 50);
      var noise = peak * 0.12 * Math.random();
      var value = bump + broad + noise;
      if (value > 255) {
        value = 255;
      }
      buffer[i] = value;
    }
    return buffer;
  }

  // 回放器：按时间线重放轨迹，并用合成数据驱动波形与频谱
  var Playback = {
    active: false,
    rafId: null,
    startTime: 0,
    data: null,
    frameIdx: 0,
    lastPoint: null,
    scaleX: 1,
    scaleY: 1,
    curVol: 0,
    curIdx: 0,
    phase: 0,
    timeBuf: null,
    freqBuf: null,
    wasRunning: false,

    begin: function (data) {
      this.data = data;
      this.frameIdx = 0;
      this.lastPoint = null;
      this.curVol = 0;
      this.curIdx = 0;
      this.phase = 0;
      this.scaleX = data.baseWidth ? state.width / data.baseWidth : 1;
      this.scaleY = data.baseHeight ? state.height / data.baseHeight : 1;
      if (!this.timeBuf) {
        this.timeBuf = new Uint8Array(FFT_SIZE);
      }
      if (!this.freqBuf) {
        this.freqBuf = new Uint8Array(FFT_SIZE / 2);
      }
      this.active = true;
      this.startTime = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    },

    // 单步推进时间线并渲染一帧，返回是否播放完毕
    step: function (now) {
      var elapsed = now - this.startTime;
      var frames = this.data.frames;

      while (this.frameIdx < frames.length && frames[this.frameIdx].t <= elapsed) {
        var f = frames[this.frameIdx];
        if (f.d) {
          var px = f.x * this.scaleX;
          var py = f.y * this.scaleY;
          if (this.lastPoint) {
            drawTrailSegment(this.lastPoint.x, this.lastPoint.y, px, py, f.v,
              hueFromFreqIndex(f.h, TrailMapping.hueRange));
          }
          this.lastPoint = { x: px, y: py };
        } else {
          this.lastPoint = null; // 笔画间断，避免连接不同笔画
        }
        this.curVol = f.v;
        this.curIdx = f.h;
        this.frameIdx++;
      }

      this.phase += 0.35;
      synthesizeWaveform(this.timeBuf, this.curVol, this.curIdx, this.phase);
      synthesizeSpectrum(this.freqBuf, this.curVol, this.curIdx);

      updateAudioGlow(this.curVol, this.curIdx);
      VolumeRipple.maybeTrigger(this.curVol, this.curIdx, now);
      drawCanvasBackground();
      if (VolumeRipple.ripples.length) {
        VolumeRipple.draw(ctx, now);
      }
      var layout = getLayout(state.width, state.height);
      WaveformRenderer.draw(ctx, state.width, state.height, this.timeBuf, this.curVol, {
        top: layout.waveTop,
        height: layout.waveHeight
      });
      var playbackSpectrum = {
        top: layout.spectrumTop,
        height: layout.spectrumHeight
      };
      SpectrumRenderer.drawVisualization(ctx, state.width, playbackSpectrum, this.freqBuf, now);
      SpectrumRenderer.drawPeakLine(
        ctx,
        state.width,
        playbackSpectrum,
        this.freqBuf,
        layout.waveTop + layout.waveHeight * 0.22
      );

      return this.frameIdx >= frames.length && elapsed > this.data.duration;
    }
  };

  /* --- 轨迹交互 --- */

  // 将频谱 bin 索引映射为 0–1 视觉比率；灵敏度 >1 抬升低频，<1 偏向高频
  function freqRatioFromIndex(freqIndex, binCount) {
    var bins = binCount || (AudioEngine.freqBuffer ? AudioEngine.freqBuffer.length : 512);
    var ratio = bins > 0 ? Math.max(0, Math.min(1, (freqIndex || 0) / bins)) : 0;
    var s = TrailMapping.freqSensitivity;
    if (!s || s === 1) {
      return ratio;
    }
    return Math.pow(ratio, 1 / s);
  }

  function hueFromFreqIndex(freqIndex, rangeOverride) {
    var base = currentTheme.trailHue.hueBase;
    var range = (typeof rangeOverride === 'number')
      ? rangeOverride
      : currentTheme.trailHue.hueRange;
    var ratio = freqRatioFromIndex(freqIndex);
    return base + ratio * range;
  }

  function trailHueFromFrequency() {
    var base = currentTheme.trailHue.hueBase;
    if (!AudioEngine.isInitialized) {
      return base + Math.random() * TrailMapping.hueRange;
    }
    if (isAudioVizActive()) {
      return hueFromFreqIndex(lastFrameAudio.freqIndex, TrailMapping.hueRange);
    }
    return hueFromFreqIndex(
      AudioEngine.getDominantFrequency().index,
      TrailMapping.hueRange
    );
  }

  function lerpHue(current, target, t) {
    var diff = ((target - current + 540) % 360) - 180;
    return (current + diff * t + 360) % 360;
  }

  function updateAudioGlow(volume, freqIndex) {
    var silent = volume < WaveformRenderer.SILENCE_THRESHOLD;
    var targetIntensity = silent ? 0 : Math.min(Math.pow(volume, 0.82) * 0.62, 0.58);
    var targetHue = silent
      ? 215
      : hueFromFreqIndex(freqIndex, TrailMapping.hueRange);
    var smooth = AudioGlow.smooth;

    AudioGlow.intensity += (targetIntensity - AudioGlow.intensity) * smooth;
    AudioGlow.hue = lerpHue(AudioGlow.hue, targetHue, smooth);

    if (AudioGlow.intensity < 0.003) {
      AudioGlow.intensity = 0;
    }
  }

  function updateLastVizSnapshot(timeData, freqData, volume) {
    if (!lastVizSnapshot.timeBuf) {
      lastVizSnapshot.timeBuf = new Uint8Array(FFT_SIZE);
    }
    if (!lastVizSnapshot.freqBuf) {
      lastVizSnapshot.freqBuf = new Uint8Array(FFT_SIZE / 2);
    }
    lastVizSnapshot.timeBuf.set(timeData);
    lastVizSnapshot.freqBuf.set(freqData);
    lastVizSnapshot.volume = volume;
    lastVizSnapshot.hasData = true;
  }

  // 发声期间定期把波形/频谱半透明叠印到持久层，强度由滑块控制
  function maybeStampSoundHistory(timeData, freqData, volume) {
    if (SoundHistory.intensity <= 0 || volume < WaveformRenderer.SILENCE_THRESHOLD) {
      soundHistoryCounter = 0;
      return;
    }

    soundHistoryCounter++;
    if (soundHistoryCounter < SOUND_HISTORY_INTERVAL) {
      return;
    }
    soundHistoryCounter = 0;

    var w = state.width;
    var h = state.height;
    if (w <= 0 || h <= 0) {
      return;
    }

    var layout = getLayout(w, h);
    var alpha = Math.min(
      SoundHistory.intensity * (0.65 + Math.min(volume, 1) * 0.35),
      0.5
    );

    soundHistoryCtx.save();
    soundHistoryCtx.globalAlpha = alpha;
    WaveformRenderer.draw(soundHistoryCtx, w, h, timeData, volume, {
      top: layout.waveTop,
      height: layout.waveHeight
    }, { glow: false, step: 4 });
    if (SpectrumRenderer.displayMode !== 'particles') {
      SpectrumRenderer.draw(soundHistoryCtx, w, {
        top: layout.spectrumTop,
        height: layout.spectrumHeight
      }, freqData);
    }
    soundHistoryCtx.restore();
  }

  // 频率越高色相越偏暖（蓝紫 → 橙红）；音量越大印记越大
  function imprintHueFromFreq(freqIndex) {
    var ratio = freqRatioFromIndex(freqIndex);
    return Math.round(260 - ratio * 245);
  }

  function drawImprintStar(context, cx, cy, outer, inner, points) {
    var step = Math.PI / points;
    context.beginPath();
    for (var i = 0; i < points * 2; i++) {
      var r = (i % 2 === 0) ? outer : inner;
      var angle = -Math.PI / 2 + i * step;
      var px = cx + Math.cos(angle) * r;
      var py = cy + Math.sin(angle) * r;
      if (i === 0) {
        context.moveTo(px, py);
      } else {
        context.lineTo(px, py);
      }
    }
    context.closePath();
  }

  function drawSoundImprint(context, shape, x, y, radius, color) {
    context.save();
    context.fillStyle = color;
    context.globalAlpha = 0.88;

    if (shape === 'square') {
      var side = radius * 1.55;
      context.fillRect(x - side / 2, y - side / 2, side, side);
    } else if (shape === 'star') {
      drawImprintStar(context, x, y, radius, radius * 0.42, 5);
      context.fill();
    } else {
      context.beginPath();
      context.arc(x, y, radius, 0, Math.PI * 2);
      context.fill();
    }
    context.restore();
  }

  // 音量超过阈值时，在波形区域随机位置留下永久彩色几何印记
  function maybeSpawnSoundImprint(volume, freqIndex) {
    if (!SoundImprint.enabled || volume < SoundImprint.threshold) {
      soundStampCounter = 0;
      return;
    }

    soundStampCounter++;
    if (soundStampCounter < IMPRINT_MIN_INTERVAL) {
      return;
    }
    soundStampCounter = 0;

    var w = state.width;
    var h = state.height;
    if (w <= 0 || h <= 0) {
      return;
    }

    var layout = getLayout(w, h);
    var x = Math.random() * w;
    var y = layout.waveTop + Math.random() * layout.waveHeight;
    var radius = 6 + Math.min(volume, 1) * 42;
    var idx = (typeof freqIndex === 'number')
      ? freqIndex
      : lastFrameAudio.freqIndex;
    var hue = imprintHueFromFreq(idx);
    var color = 'hsl(' + hue + ', 92%, 58%)';

    drawSoundImprint(soundHistoryCtx, SoundImprint.shape, x, y, radius, color);
  }

  /* --- 样本打击垫（自定义音频样本触发） --- */
  var SAMPLE_DEFAULT_KEYS = ['a', 's', 'd', 'f', 'g', 'h'];
  var SAMPLE_DEFAULT_HUES = [15, 45, 120, 200, 260, 310];

  var SampleLibrary = {
    MAX_SLOTS: 6,
    slots: [],
    keyListenSlot: null,
    uploadTargetSlot: null,
    scheduledTimers: [],
    activePlaybackCount: 0,
    vizDriveStrength: 1.35,

    init: function () {
      this.slots = [];
      for (var i = 0; i < this.MAX_SLOTS; i++) {
        this.slots.push({
          id: i,
          name: '',
          rawData: null,
          buffer: null,
          key: SAMPLE_DEFAULT_KEYS[i],
          shape: i % 3 === 0 ? 'circle' : (i % 3 === 1 ? 'star' : 'square'),
          hue: SAMPLE_DEFAULT_HUES[i],
          sizeMin: 8,
          sizeMax: 34 + i * 2,
          envelope: [],
          beatPeaks: []
        });
      }
    },

    onContextClosed: function () {
      this.clearScheduledVisuals();
      this.activePlaybackCount = 0;
      for (var i = 0; i < this.slots.length; i++) {
        this.slots[i].buffer = null;
      }
    },

    getBufferPeak: function (buffer) {
      if (!buffer) {
        return 0;
      }
      var peak = 0;
      var ch;
      for (ch = 0; ch < buffer.numberOfChannels; ch++) {
        var data = buffer.getChannelData(ch);
        var i;
        for (i = 0; i < data.length; i++) {
          var abs = data[i] < 0 ? -data[i] : data[i];
          if (abs > peak) {
            peak = abs;
          }
        }
      }
      return peak;
    },

    clearScheduledVisuals: function () {
      for (var i = 0; i < this.scheduledTimers.length; i++) {
        window.clearTimeout(this.scheduledTimers[i]);
      }
      this.scheduledTimers.length = 0;
    },

    ensureAudio: function () {
      if (!AudioEngine.init()) {
        return Promise.reject(new Error('音频引擎初始化失败'));
      }
      if (!AudioEngine.sampleGain && AudioEngine.audioContext) {
        AudioEngine.sampleGain = AudioEngine.audioContext.createGain();
        AudioEngine.sampleGain.gain.value = 0.85;
        AudioEngine.sampleGain.connect(AudioEngine.audioContext.destination);
      }
      return AudioEngine._resumeContext();
    },

    restoreBuffers: function () {
      var self = this;
      var promises = [];
      for (var i = 0; i < this.slots.length; i++) {
        (function (slot) {
          if (!slot.rawData || slot.buffer) {
            return;
          }
          promises.push(new Promise(function (resolve, reject) {
            AudioEngine.audioContext.decodeAudioData(
              slot.rawData.slice(0),
              function (buffer) {
                slot.buffer = buffer;
                resolve();
              },
              reject
            );
          }));
        })(this.slots[i]);
      }
      return Promise.all(promises);
    },

    analyzeBuffer: function (buffer) {
      var channel = buffer.getChannelData(0);
      var sampleRate = buffer.sampleRate;
      var windowSize = Math.max(Math.floor(sampleRate * 0.025), 1);
      var envelope = [];
      var i;
      for (i = 0; i < channel.length; i += windowSize) {
        var sum = 0;
        var end = Math.min(i + windowSize, channel.length);
        var j;
        for (j = i; j < end; j++) {
          sum += channel[j] * channel[j];
        }
        var rms = Math.sqrt(sum / (end - i));
        envelope.push({
          t: (i / sampleRate) * 1000,
          vol: Math.min(rms * 4.2, 1)
        });
      }

      var beatPeaks = [];
      var lastBeat = -999;
      for (i = 1; i < envelope.length - 1; i++) {
        var e = envelope[i];
        if (
          e.vol > 0.22 &&
          e.vol > envelope[i - 1].vol &&
          e.vol >= envelope[i + 1].vol &&
          e.t - lastBeat > 110
        ) {
          beatPeaks.push(e.t);
          lastBeat = e.t;
        }
      }
      return { envelope: envelope, beatPeaks: beatPeaks };
    },

    loadFile: function (slotIndex, file) {
      var self = this;
      var slot = this.slots[slotIndex];
      if (!slot || !file) {
        return Promise.reject(new Error('无效样本槽位'));
      }
      return this.ensureAudio().then(function () {
        return new Promise(function (resolve, reject) {
          var reader = new FileReader();
          reader.onload = function () {
            var arrayBuffer = reader.result;
            AudioEngine.audioContext.decodeAudioData(
              arrayBuffer.slice(0),
              function (buffer) {
                var analysis = self.analyzeBuffer(buffer);
                slot.rawData = arrayBuffer;
                slot.buffer = buffer;
                slot.name = file.name.replace(/\.[^.]+$/, '').slice(0, 18);
                slot.envelope = analysis.envelope;
                slot.beatPeaks = analysis.beatPeaks;
                self.renderUI();
                resolve(slot);
              },
              reject
            );
          };
          reader.onerror = function () {
            reject(new Error('读取文件失败'));
          };
          reader.readAsArrayBuffer(file);
        });
      });
    },

    playSlot: function (slotIndex, visualX, visualY, previewOnly) {
      var slot = this.slots[slotIndex];
      if (!slot || !slot.buffer) {
        return Promise.resolve();
      }
      var self = this;
      return this.ensureAudio()
        .then(function () {
          if (!slot.buffer && slot.rawData) {
            return self.restoreBuffers();
          }
        })
        .then(function () {
          var ctx = AudioEngine.audioContext;
          var source = ctx.createBufferSource();
          source.buffer = slot.buffer;

          var peak = self.getBufferPeak(slot.buffer);
          var normGain = peak > 0.0001 ? (0.8 / peak) : 1;
          var driveGain = self.vizDriveStrength || 1.35;

          var gainAnalyser = ctx.createGain();
          gainAnalyser.gain.value = normGain * driveGain;
          gainAnalyser.connect(AudioEngine.analyser);

          source.connect(gainAnalyser);
          source.connect(AudioEngine.sampleGain);

          self.activePlaybackCount++;
          ensureLoop();

          source.onended = function () {
            try {
              source.disconnect();
            } catch (e1) {}
            try {
              gainAnalyser.disconnect();
            } catch (e2) {}
            self.activePlaybackCount = Math.max(0, self.activePlaybackCount - 1);
          };

          source.start(0);
          if (!previewOnly) {
            self.triggerVisuals(slotIndex, visualX, visualY);
          }
        })
        .catch(function (err) {
          setStatus('样本播放失败：' + (err.message || '请重试'), 'error');
        });
    },

    triggerVisuals: function (slotIndex, visualX, visualY) {
      var slot = this.slots[slotIndex];
      if (!slot) {
        return;
      }

      var w = state.width;
      var h = state.height;
      if (w <= 0 || h <= 0) {
        return;
      }

      var layout = getLayout(w, h);
      var baseX = (typeof visualX === 'number') ? visualX : w * (0.35 + slotIndex * 0.05);
      var baseY = (typeof visualY === 'number') ? visualY : layout.waveTop + layout.waveHeight * 0.45;
      var self = this;

      if (!slot.envelope.length) {
        self._drawSampleImprint(slot, baseX, baseY, 0.75);
        self._refreshSampleVisual();
        return;
      }

      slot.envelope.forEach(function (e, idx) {
        if (e.vol < 0.07) {
          return;
        }
        var timer = window.setTimeout(function () {
          if (e.vol > 0.12) {
            var angle = (idx / Math.max(slot.envelope.length, 1)) * Math.PI * 2;
            var spread = 30 + e.vol * 90;
            var x = baseX + Math.cos(angle) * spread;
            var y = baseY + Math.sin(angle) * spread * 0.55;
            self._drawSampleImprint(slot, x, y, e.vol);
          }
        }, e.t);
        self.scheduledTimers.push(timer);
      });

      slot.beatPeaks.forEach(function (t) {
        var timer = window.setTimeout(function () {
          self._triggerBeatEffect(slot, baseX, baseY);
        }, t);
        self.scheduledTimers.push(timer);
      });

      self._refreshSampleVisual();
    },

    _refreshSampleVisual: function () {
      if (!isAudioVizActive() && !Playback.active) {
        drawCanvasBackground();
      } else {
        ensureLoop();
      }
    },

    _drawSampleImprint: function (slot, x, y, vol) {
      var radius = slot.sizeMin + vol * (slot.sizeMax - slot.sizeMin);
      var color = 'hsl(' + slot.hue + ', 92%, 58%)';
      drawSoundImprint(soundHistoryCtx, slot.shape, x, y, radius, color);
      if (!isAudioVizActive() && !Playback.active) {
        drawCanvasBackground();
      }
    },

    _triggerBeatEffect: function (slot, x, y) {
      var i;
      for (i = 0; i < 8; i++) {
        var angle = (i / 8) * Math.PI * 2;
        this._drawSampleImprint(
          slot,
          x + Math.cos(angle) * 22,
          y + Math.sin(angle) * 14,
          0.75
        );
      }
      this._drawSampleImprint(slot, x, y, 1);
      this._refreshSampleVisual();
    },

    startKeyListen: function (slotIndex) {
      this.keyListenSlot = slotIndex;
      this.renderUI();
      setStatus('请按下要绑定的键盘按键…', '');
    },

    assignKey: function (key) {
      if (this.keyListenSlot === null) {
        return;
      }
      var slot = this.slots[this.keyListenSlot];
      var normalized = key.length === 1 ? key.toLowerCase() : key;
      var i;
      for (i = 0; i < this.slots.length; i++) {
        if (i !== slot.id && this.slots[i].key === normalized) {
          this.slots[i].key = '';
        }
      }
      slot.key = normalized;
      this.keyListenSlot = null;
      this.renderUI();
      setStatus('样本「' + (slot.name || ('槽位 ' + (slot.id + 1))) + '」已绑定按键 ' + normalized.toUpperCase(), 'success');
    },

    cancelKeyListen: function () {
      this.keyListenSlot = null;
      this.renderUI();
    },

    handleKeyDown: function (event) {
      if (this.isTypingContext(event.target)) {
        return;
      }
      if (this.keyListenSlot !== null) {
        if (event.key === 'Escape') {
          this.cancelKeyListen();
          event.preventDefault();
          return;
        }
        if (event.key && event.key.length === 1) {
          this.assignKey(event.key);
          event.preventDefault();
        }
        return;
      }
      if (Playback.active && Recorder.recording) {
        return;
      }
      var key = event.key ? event.key.toLowerCase() : '';
      var i;
      for (i = 0; i < this.slots.length; i++) {
        var slot = this.slots[i];
        if (slot.buffer && slot.key && slot.key === key) {
          this.playSlot(i);
          event.preventDefault();
          return;
        }
      }
    },

    isTypingContext: function (target) {
      if (!target) {
        return false;
      }
      var tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    },

    getLoadedCount: function () {
      var n = 0;
      for (var i = 0; i < this.slots.length; i++) {
        if (this.slots[i].buffer) {
          n++;
        }
      }
      return n;
    },

    renderUI: function () {
      if (!sampleSlotsEl) {
        return;
      }

      var html = '';
      var i;
      for (i = 0; i < this.slots.length; i++) {
        var slot = this.slots[i];
        var loaded = !!slot.buffer;
        var listening = this.keyListenSlot === i;
        html += '<div class="sample-slot' + (loaded ? ' is-loaded' : '') +
          (listening ? ' is-listening' : '') + '" data-slot="' + i + '">';
        html += '<div class="sample-slot__head">';
        html += '<span class="sample-slot__index">' + (i + 1) + '</span>';
        html += '<span class="sample-slot__name">' +
          (loaded ? slot.name : '空槽位 · 点击上传') + '</span>';
        html += '</div>';
        html += '<div class="sample-slot__actions">';
        html += '<button type="button" class="sample-btn sample-btn--key" data-action="play" data-slot="' +
          i + '" title="触发样本"' + (loaded ? '' : ' disabled') + '>' +
          (slot.key ? slot.key.toUpperCase() : '—') + '</button>';
        html += '<button type="button" class="sample-btn" data-action="upload" data-slot="' +
          i + '">上传</button>';
        html += '<button type="button" class="sample-btn" data-action="preview" data-slot="' +
          i + '"' + (loaded ? '' : ' disabled') + '>预听</button>';
        html += '<button type="button" class="sample-btn sample-btn--listen' +
          (listening ? ' is-waiting' : '') + '" data-action="bind" data-slot="' +
          i + '"' + (loaded ? '' : ' disabled') + '>绑键</button>';
        html += '</div>';
        if (loaded) {
          html += '<div class="sample-slot__style">';
          html += '<label>印记形状<select data-action="shape" data-slot="' + i + '">';
          html += '<option value="circle"' + (slot.shape === 'circle' ? ' selected' : '') + '>圆形</option>';
          html += '<option value="star"' + (slot.shape === 'star' ? ' selected' : '') + '>星形</option>';
          html += '<option value="square"' + (slot.shape === 'square' ? ' selected' : '') + '>方形</option>';
          html += '</select></label>';
          html += '<label>色相<input type="range" min="0" max="360" step="5" value="' +
            slot.hue + '" data-action="hue" data-slot="' + i + '"></label>';
          html += '<label>最小尺寸<input type="range" min="4" max="30" step="1" value="' +
            slot.sizeMin + '" data-action="sizeMin" data-slot="' + i + '"></label>';
          html += '<label>最大尺寸<input type="range" min="12" max="60" step="1" value="' +
            slot.sizeMax + '" data-action="sizeMax" data-slot="' + i + '"></label>';
          html += '</div>';
        }
        html += '</div>';
      }
      sampleSlotsEl.innerHTML = html;

      if (samplePadBar) {
        var padHtml = '';
        for (i = 0; i < this.slots.length; i++) {
          slot = this.slots[i];
          if (!slot.buffer) {
            continue;
          }
          padHtml += '<button type="button" class="sample-pad-btn is-loaded" data-pad="' + i +
            '" title="' + slot.name + '">';
          padHtml += (slot.key ? slot.key.toUpperCase() : (i + 1));
          padHtml += '<span class="sample-pad-btn__sub">' + slot.name + '</span>';
          padHtml += '</button>';
        }
        samplePadBar.innerHTML = padHtml;
      }
    }
  };

  SampleLibrary.init();

  function drawVizSnapshot(targetCtx, timeData, freqData, volume) {
    if (!timeData || !freqData || state.width <= 0 || state.height <= 0) {
      return;
    }
    var layout = getLayout(state.width, state.height);
    WaveformRenderer.draw(targetCtx, state.width, state.height, timeData, volume, {
      top: layout.waveTop,
      height: layout.waveHeight
    });
    SpectrumRenderer.drawVisualization(targetCtx, state.width, {
      top: layout.spectrumTop,
      height: layout.spectrumHeight
    }, freqData, performance.now());
  }

  function composeArtworkForExport() {
    var w = state.width;
    var h = state.height;
    if (w <= 0 || h <= 0) {
      return;
    }

    if (bgCanvas.width > 0) {
      ctx.drawImage(bgCanvas, 0, 0, w, h);
    }
    if (soundHistoryCanvas.width > 0) {
      ctx.drawImage(soundHistoryCanvas, 0, 0, w, h);
    }

    if (state.isRunning && AudioEngine.isInitialized) {
      var timeData = AudioEngine.getTimeDomainData();
      var freqData = AudioEngine.getFrequencyData();
      var vol = AudioEngine.getAverageVolume(timeData);
      drawVizSnapshot(ctx, timeData, freqData, vol);
    } else if (lastVizSnapshot.hasData) {
      drawVizSnapshot(ctx, lastVizSnapshot.timeBuf, lastVizSnapshot.freqBuf, lastVizSnapshot.volume);
    }

    if (trailCanvas.width > 0) {
      ctx.drawImage(trailCanvas, 0, 0, w, h);
    }
  }

  function getCanvasPos(event) {
    var rect = mainCanvas.getBoundingClientRect();
    var clientX;
    var clientY;

    if (event.touches && event.touches.length) {
      clientX = event.touches[0].clientX;
      clientY = event.touches[0].clientY;
    } else if (event.changedTouches && event.changedTouches.length) {
      clientX = event.changedTouches[0].clientX;
      clientY = event.changedTouches[0].clientY;
    } else {
      clientX = event.clientX;
      clientY = event.clientY;
    }

    var scaleX = rect.width > 0 ? state.width / rect.width : 1;
    var scaleY = rect.height > 0 ? state.height / rect.height : 1;

    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY
    };
  }

  // 轨迹：主频→色相，音量→饱和度/线宽/抖动，Y→基础线宽（声音驱动视觉）
  function drawTrailSegment(x0, y0, x1, y1, volumeOverride, hueOverride) {
    var w = state.width;
    var h = state.height;
    if (w <= 0 || h <= 0) {
      return;
    }

    var volume = (typeof volumeOverride === 'number')
      ? volumeOverride
      : lastFrameAudio.volume;
    var hue = (typeof hueOverride === 'number')
      ? hueOverride
      : trailHueFromFrequency();
    var saturation = Math.round(42 + Math.min(volume, 1) * 53);
    var lightness = Math.round(46 + Math.min(volume, 1) * 14);
    var lineWidth = (y1 / h) * 20 * (1 + volume * TrailMapping.widthCoeff);
    if (lineWidth < 1) {
      lineWidth = 1;
    }

    var jitterOn = volume > WaveformRenderer.SILENCE_THRESHOLD;
    function jitter() {
      return jitterOn ? (Math.random() * 2 - 1) * TRAIL_JITTER : 0;
    }

    trailCtx.strokeStyle = 'hsla(' + hue + ', ' + saturation + '%, ' + lightness + '%, 0.62)';
    trailCtx.lineWidth = lineWidth;
    trailCtx.lineCap = 'round';
    trailCtx.lineJoin = 'round';
    trailCtx.beginPath();
    trailCtx.moveTo(x0 + jitter(), y0 + jitter());
    trailCtx.lineTo(x1 + jitter(), y1 + jitter());
    trailCtx.stroke();
  }

  function repaintIdle() {
    drawCanvasBackground();
  }

  // 轨迹写入离屏画布后同步到主画布；主循环异常停止时也能立即看到笔迹
  function syncTrailToScreen() {
    if (loopId === null) {
      renderFrame();
      ensureLoop();
    } else if (!state.isRunning) {
      repaintIdle();
    }
  }

  function onPointerDown(event) {
    if (Playback.active) {
      return;
    }
    if (event.button !== undefined && event.button !== 0) {
      return;
    }
    var pos = getCanvasPos(event);
    trail.drawing = true;
    trail.hasDragged = false;
    trail.startX = pos.x;
    trail.startY = pos.y;
    trail.lastX = pos.x;
    trail.lastY = pos.y;
    trail.startTime = (typeof performance !== 'undefined' ? performance.now() : Date.now());

    if (event.cancelable) {
      event.preventDefault();
    }
  }

  function onPointerMove(event) {
    if (!trail.drawing) {
      return;
    }
    var pos = getCanvasPos(event);

    if (!trail.hasDragged) {
      var dx = pos.x - trail.startX;
      var dy = pos.y - trail.startY;
      if (dx * dx + dy * dy > DRAG_THRESHOLD * DRAG_THRESHOLD) {
        trail.hasDragged = true;
        drawTrailSegment(trail.startX, trail.startY, pos.x, pos.y);
        trail.lastX = pos.x;
        trail.lastY = pos.y;
        syncTrailToScreen();
      }
      if (event.cancelable) {
        event.preventDefault();
      }
      return;
    }

    drawTrailSegment(trail.lastX, trail.lastY, pos.x, pos.y);
    trail.lastX = pos.x;
    trail.lastY = pos.y;

    syncTrailToScreen();
    if (event.cancelable) {
      event.preventDefault();
    }
  }

  function onPointerUp(event) {
    if (!trail.drawing) {
      return;
    }
    trail.drawing = false;

    if (event && event.cancelable) {
      event.preventDefault();
    }
  }

  function clearTrail() {
    if (trailCanvas.width <= 0 || trailCanvas.height <= 0) {
      return;
    }
    trailCtx.save();
    trailCtx.setTransform(1, 0, 0, 1, 0, 0);
    trailCtx.clearRect(0, 0, trailCanvas.width, trailCanvas.height);
    trailCtx.restore();

    if (soundHistoryCanvas.width > 0 && soundHistoryCanvas.height > 0) {
      soundHistoryCtx.save();
      soundHistoryCtx.setTransform(1, 0, 0, 1, 0, 0);
      soundHistoryCtx.clearRect(0, 0, soundHistoryCanvas.width, soundHistoryCanvas.height);
      soundHistoryCtx.restore();
    }
    soundStampCounter = 0;
    soundHistoryCounter = 0;
    SampleLibrary.clearScheduledVisuals();
  }

  /* --- 保存 PNG --- */
  function buildFileName() {
    var d = new Date();
    function pad(n) {
      return (n < 10 ? '0' : '') + n;
    }
    return 'sound-doodle-' +
      d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + '-' +
      pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()) + '.png';
  }

  function triggerDownload(href, fileName, revoke) {
    var link = document.createElement('a');
    link.href = href;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    if (revoke) {
      window.setTimeout(function () {
        URL.revokeObjectURL(href);
      }, 1000);
    }
  }

  function restoreMainCanvas(snapshot) {
    if (snapshot) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.putImageData(snapshot, 0, 0);
      ctx.restore();
    } else if (state.isRunning) {
      renderFrame();
    } else {
      drawCanvasBackground();
    }
  }

  // 合成声纹层 + 波形/频谱快照 + 轨迹 → 导出 PNG → 恢复，不打断音频
  function saveArtwork() {
    var snapshot = null;
    try {
      snapshot = ctx.getImageData(0, 0, mainCanvas.width, mainCanvas.height);
    } catch (e) {
      snapshot = null;
    }

    composeArtworkForExport();

    var fileName = buildFileName();
    var hasSoundLayer = lastVizSnapshot.hasData || state.isRunning ||
      (soundHistoryCanvas.width > 0);

    if (typeof mainCanvas.toBlob === 'function') {
      mainCanvas.toBlob(function (blob) {
        restoreMainCanvas(snapshot);
        if (!blob) {
          setStatus('导出失败，请重试', 'error');
          return;
        }
        triggerDownload(URL.createObjectURL(blob), fileName, true);
        if (hasSoundLayer) {
          setStatus('作品已保存（含声纹/波形/轨迹）：' + fileName, 'success');
        } else {
          setStatus('作品已保存：' + fileName + '（建议先「开始涂鸦」并发声，作品会更丰富）', 'success');
        }
      }, 'image/png');
    } else {
      try {
        triggerDownload(mainCanvas.toDataURL('image/png'), fileName, false);
        setStatus('作品已保存：' + fileName, 'success');
      } catch (e2) {
        setStatus('导出失败：' + (e2.message || '请重试'), 'error');
      } finally {
        restoreMainCanvas(snapshot);
      }
    }
  }

  function bindTrailEvents() {
    mainCanvas.addEventListener('mousedown', onPointerDown);
    window.addEventListener('mousemove', onPointerMove);
    window.addEventListener('mouseup', onPointerUp);

    mainCanvas.addEventListener('touchstart', onPointerDown, { passive: false });
    mainCanvas.addEventListener('touchmove', onPointerMove, { passive: false });
    mainCanvas.addEventListener('touchend', onPointerUp, { passive: false });
    mainCanvas.addEventListener('touchcancel', onPointerUp, { passive: false });

    mainCanvas.addEventListener('contextmenu', function (e) {
      e.preventDefault();
    });
  }

  /* --- 动画循环 --- */
  var lastStatusUpdate = 0;

  function mainLoop(timestamp) {
    loopId = null;
    var now = timestamp || performance.now();
    var volume = 0;

    try {
      volume = renderFrame(now);

      if (Recorder.recording) {
        var dragging = trail.drawing && trail.hasDragged;
        Recorder.captureFrame(now, volume, lastFrameAudio.freqIndex, dragging, trail.lastX, trail.lastY);
      }

      if (state.isRunning && (!lastStatusUpdate || now - lastStatusUpdate > 250) && !Recorder.recording) {
        lastStatusUpdate = now;
        var label = volume < WaveformRenderer.SILENCE_THRESHOLD ? '静音' : '发声';
        setStatus(
          '波形 + 频谱可视化中 · ' + label + ' · 音量 ' + (volume * 100).toFixed(0) + '%',
          'success'
        );
      }
    } catch (err) {
      console.error('[SoundDoodle] mainLoop error:', err);
    }

    if (
      state.isRunning ||
      Recorder.recording ||
      SampleLibrary.activePlaybackCount > 0 ||
      VolumeRipple.ripples.length > 0
    ) {
      loopId = requestAnimationFrame(mainLoop);
    } else {
      drawCanvasBackground();
    }
  }

  function ensureLoop() {
    if (loopId === null) {
      loopId = requestAnimationFrame(mainLoop);
    }
  }

  function stopLoop() {
    if (loopId !== null) {
      cancelAnimationFrame(loopId);
      loopId = null;
    }
    lastStatusUpdate = 0;
  }

  /* --- 麦克风启停 --- */
  function beginVisualization() {
    if (!AudioEngine.init()) {
      setStatus('音频引擎初始化失败，请刷新页面重试', 'error');
      return Promise.reject();
    }

    return AudioEngine._resumeContext().then(function () {
      state.isRunning = true;
      lastStatusUpdate = 0;
      if (canvasGuide) {
        canvasGuide.classList.add('is-hidden');
      }
      updateButtonStates();
      ensureLoop();
    });
  }

  function authorizeAndStart() {
    if (!BrowserSupport.isSupported) {
      setStatus('请使用 Chrome 或 Edge 浏览器', 'error');
      return;
    }

    if (state.isRunning || state.isRequesting) {
      return;
    }

    state.isRequesting = true;
    updateButtonStates();
    setStatus('正在请求麦克风权限，请在浏览器弹窗中选择「允许」…', '');

    AudioEngine.requestMicrophone()
      .then(function () {
        state.micAuthorized = true;
        state.isRequesting = false;
        setStatus('麦克风授权成功，正在启动可视化…', 'success');
        return beginVisualization();
      })
      .catch(function (err) {
        state.isRequesting = false;
        state.isRunning = false;

        if (!state.micAuthorized) {
          setStatus(AudioEngine.getErrorMessage(err), 'error');
        } else {
          setStatus('授权成功但启动失败，请再次点击「开始涂鸦」重试', 'error');
        }
        updateButtonStates();
      });
  }

  function stopDoodle() {
    state.isRunning = false;
    state.micAuthorized = false;
    stopLoop();
    AudioEngine.dispose();
    drawCanvasBackground();

    if (canvasGuide) {
      canvasGuide.classList.remove('is-hidden');
    }

    updateButtonStates();
    setStatus('已停止涂鸦，麦克风已关闭', '');
  }

  /* --- 录制 / 回放控制 --- */
  function showBadge(text, kind) {
    if (!statusBadge) {
      return;
    }
    statusBadge.textContent = text;
    statusBadge.className = 'canvas-badge is-visible' + (kind ? ' canvas-badge--' + kind : '');
  }

  function hideBadge() {
    if (statusBadge) {
      statusBadge.className = 'canvas-badge';
    }
  }

  function startRecording() {
    if (Recorder.recording || Playback.active) {
      return;
    }
    Recorder.start();
    ensureLoop(); // 保证动画循环运行以逐帧采样
    if (btnRecord) {
      btnRecord.textContent = '停止录制';
      btnRecord.classList.add('btn--recording');
    }
    showBadge('● 录制中', 'rec');
    updateButtonStates();
    setStatus('开始录制：正在记录轨迹 / 音量 / 主频…', 'success');
  }

  function stopRecording() {
    if (!Recorder.recording) {
      return;
    }
    var data = Recorder.finalize();
    if (btnRecord) {
      btnRecord.textContent = '开始录制';
      btnRecord.classList.remove('btn--recording');
    }
    hideBadge();
    updateButtonStates();

    var secs = (data.duration / 1000).toFixed(1);
    setStatus(
      '录制完成 · 时长 ' + secs + 's · 帧 ' + data.frames.length +
      '（点击「回放」或「保存录制」）',
      'success'
    );

    if (!state.isRunning) {
      stopLoop();
      drawCanvasBackground();
    }
  }

  function startPlayback() {
    var data = Recorder.data;
    if (!data || Playback.active || Recorder.recording) {
      return;
    }
    if ((!data.frames || !data.frames.length)) {
      setStatus('没有可回放的录制数据', 'warning');
      return;
    }

    // 暂停实时音频输入
    Playback.wasRunning = state.isRunning;
    if (state.isRunning) {
      state.isRunning = false;
      if (AudioEngine.audioContext && AudioEngine.audioContext.state === 'running') {
        AudioEngine.audioContext.suspend().catch(function () {});
      }
    }
    stopLoop();

    // 从头重放：清空轨迹
    clearTrail();

    // 还原录制时的配色主题，保持观感一致
    if (data.theme && THEMES[data.theme]) {
      applyTheme(data.theme, false);
    }

    Playback.begin(data);
    if (canvasGuide) {
      canvasGuide.classList.add('is-hidden');
    }
    if (btnPlay) {
      btnPlay.textContent = '停止回放';
    }
    showBadge('▶ 回放中', 'play');
    updateButtonStates();
    setStatus('回放中…（音频输入已暂停）', '');
    Playback.rafId = requestAnimationFrame(playbackLoop);
  }

  function playbackLoop(now) {
    if (!Playback.active) {
      return;
    }
    var done = Playback.step(now || performance.now());
    if (done) {
      finishPlayback(true);
    } else {
      Playback.rafId = requestAnimationFrame(playbackLoop);
    }
  }

  function finishPlayback(completed) {
    if (!Playback.active) {
      return;
    }
    Playback.active = false;
    if (Playback.rafId !== null) {
      cancelAnimationFrame(Playback.rafId);
      Playback.rafId = null;
    }
    hideBadge();
    if (btnPlay) {
      btnPlay.textContent = '回放';
    }

    // 若回放前处于实时模式则恢复
    if (Playback.wasRunning) {
      if (AudioEngine.audioContext && AudioEngine.audioContext.state === 'suspended') {
        AudioEngine.audioContext.resume().catch(function () {});
      }
      state.isRunning = true;
      lastStatusUpdate = 0;
      ensureLoop();
    } else {
      if (VolumeRipple.ripples.length) {
        ensureLoop();
      } else {
        drawCanvasBackground();
      }
    }
    Playback.wasRunning = false;

    updateButtonStates();
    setStatus(completed ? '回放结束' : '已停止回放', completed ? 'success' : '');
  }

  function stopPlayback() {
    finishPlayback(false);
  }

  /* --- 录制文件保存 / 加载 --- */
  function buildRecFileName() {
    var d = new Date();
    function pad(n) {
      return (n < 10 ? '0' : '') + n;
    }
    return 'sound-doodle-rec-' +
      d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + '-' +
      pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()) + '.json';
  }

  function saveRecording() {
    var data = Recorder.data;
    if (!data) {
      setStatus('暂无录制数据可保存，请先录制', 'warning');
      return;
    }
    try {
      var json = JSON.stringify(data);
      var blob = new Blob([json], { type: 'application/json' });
      triggerDownload(URL.createObjectURL(blob), buildRecFileName(), true);
      var kb = (json.length / 1024).toFixed(1);
      setStatus('录制已保存为 JSON（约 ' + kb + ' KB）', 'success');
    } catch (e) {
      setStatus('保存录制失败：' + (e.message || '请重试'), 'error');
    }
  }

  function loadRecordingFromText(text) {
    var data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      setStatus('加载失败：文件不是有效的 JSON', 'error');
      return;
    }

    if (!data || !Array.isArray(data.frames)) {
      setStatus('加载失败：不是有效的涂鸦录制文件', 'error');
      return;
    }

    Recorder.data = data;
    updateButtonStates();
    var secs = ((data.duration || 0) / 1000).toFixed(1);
    setStatus(
      '已加载录制 · 时长 ' + secs + 's · 帧 ' + data.frames.length +
      '，点击「回放」播放',
      'success'
    );
  }

  function onRecFileChange(event) {
    var file = event.target.files && event.target.files[0];
    if (!file) {
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      loadRecordingFromText(String(reader.result));
    };
    reader.onerror = function () {
      setStatus('读取文件失败，请重试', 'error');
    };
    reader.readAsText(file);
    event.target.value = ''; // 允许重复选择同一文件
  }

  /* --- 控制栏 --- */
  /* --- 样本库面板 --- */
  function setupSampleLibrary() {
    SampleLibrary.renderUI();

    if (sampleVizDrive) {
      SampleLibrary.vizDriveStrength = parseFloat(sampleVizDrive.value) || SampleLibrary.vizDriveStrength;
      if (sampleVizDriveValue) {
        sampleVizDriveValue.textContent = SampleLibrary.vizDriveStrength.toFixed(2);
      }
      sampleVizDrive.addEventListener('input', function () {
        var v = parseFloat(sampleVizDrive.value);
        if (!isNaN(v)) {
          SampleLibrary.vizDriveStrength = v;
          if (sampleVizDriveValue) {
            sampleVizDriveValue.textContent = v.toFixed(2);
          }
        }
      });
    }

    if (sampleToggle && samplePanel) {
      sampleToggle.addEventListener('click', function () {
        var collapsed = samplePanel.classList.toggle('is-collapsed');
        sampleToggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      });
    }

    if (sampleSlotsEl) {
      sampleSlotsEl.addEventListener('click', function (event) {
        var btn = event.target.closest('[data-action]');
        if (!btn) {
          return;
        }
        var slotIndex = parseInt(btn.getAttribute('data-slot'), 10);
        var action = btn.getAttribute('data-action');
        if (isNaN(slotIndex)) {
          return;
        }
        if (action === 'play') {
          SampleLibrary.playSlot(slotIndex);
        } else if (action === 'upload') {
          SampleLibrary.uploadTargetSlot = slotIndex;
          if (sampleFileInput) {
            sampleFileInput.click();
          }
        } else if (action === 'preview') {
          SampleLibrary.playSlot(slotIndex, null, null, true);
        } else if (action === 'bind') {
          SampleLibrary.startKeyListen(slotIndex);
        }
      });

      sampleSlotsEl.addEventListener('change', function (event) {
        var el = event.target;
        var slotIndex = parseInt(el.getAttribute('data-slot'), 10);
        var action = el.getAttribute('data-action');
        if (isNaN(slotIndex) || !SampleLibrary.slots[slotIndex]) {
          return;
        }
        var slot = SampleLibrary.slots[slotIndex];
        if (action === 'shape') {
          slot.shape = el.value;
        } else if (action === 'hue') {
          slot.hue = parseInt(el.value, 10) || slot.hue;
        } else if (action === 'sizeMin') {
          slot.sizeMin = parseInt(el.value, 10) || slot.sizeMin;
          if (slot.sizeMin > slot.sizeMax) {
            slot.sizeMax = slot.sizeMin;
          }
        } else if (action === 'sizeMax') {
          slot.sizeMax = parseInt(el.value, 10) || slot.sizeMax;
          if (slot.sizeMax < slot.sizeMin) {
            slot.sizeMin = slot.sizeMax;
          }
        }
      });
    }

    if (samplePadBar) {
      samplePadBar.addEventListener('click', function (event) {
        var btn = event.target.closest('[data-pad]');
        if (!btn) {
          return;
        }
        var slotIndex = parseInt(btn.getAttribute('data-pad'), 10);
        if (!isNaN(slotIndex)) {
          SampleLibrary.playSlot(slotIndex);
        }
      });
    }

    if (sampleFileInput) {
      sampleFileInput.addEventListener('change', function (event) {
        var file = event.target.files && event.target.files[0];
        var slotIndex = SampleLibrary.uploadTargetSlot;
        event.target.value = '';
        SampleLibrary.uploadTargetSlot = null;
        if (!file || slotIndex === null || slotIndex === undefined) {
          return;
        }
        if (SampleLibrary.getLoadedCount() >= SampleLibrary.MAX_SLOTS && !SampleLibrary.slots[slotIndex].buffer) {
          setStatus('样本槽位已满（最多 ' + SampleLibrary.MAX_SLOTS + ' 个）', 'warning');
          return;
        }
        setStatus('正在解码样本…', '');
        SampleLibrary.loadFile(slotIndex, file)
          .then(function (slot) {
            setStatus(
              '样本「' + slot.name + '」已加载 · 按键 ' +
              (slot.key ? slot.key.toUpperCase() : '—') + ' 或点击打击垫触发',
              'success'
            );
          })
          .catch(function (err) {
            setStatus('样本加载失败：' + (err.message || '请重试'), 'error');
          });
      });
    }

    window.addEventListener('keydown', function (event) {
      SampleLibrary.handleKeyDown(event);
    });
  }

  /* --- 声音印记设置面板 --- */
  function setupSoundImprintControls() {
    if (historyIntensity) {
      SoundHistory.intensity = parseFloat(historyIntensity.value);
      if (isNaN(SoundHistory.intensity)) {
        SoundHistory.intensity = 0.07;
      }
      if (historyIntensityValue) {
        historyIntensityValue.textContent = SoundHistory.intensity.toFixed(2);
      }
      historyIntensity.addEventListener('input', function () {
        var v = parseFloat(historyIntensity.value);
        if (!isNaN(v)) {
          SoundHistory.intensity = v;
          soundHistoryCounter = 0;
          if (historyIntensityValue) {
            historyIntensityValue.textContent = v.toFixed(2);
          }
        }
      });
    }

    if (imprintEnabled) {
      SoundImprint.enabled = imprintEnabled.checked;
      imprintEnabled.addEventListener('change', function () {
        SoundImprint.enabled = imprintEnabled.checked;
        soundStampCounter = 0;
        setStatus(
          SoundImprint.enabled ? '声音印记模式已开启' : '声音印记模式已关闭',
          'success'
        );
      });
    }

    if (imprintThreshold) {
      SoundImprint.threshold = parseFloat(imprintThreshold.value) || SoundImprint.threshold;
      if (imprintThresholdValue) {
        imprintThresholdValue.textContent = SoundImprint.threshold.toFixed(2);
      }
      imprintThreshold.addEventListener('input', function () {
        var v = parseFloat(imprintThreshold.value);
        if (!isNaN(v)) {
          SoundImprint.threshold = v;
          if (imprintThresholdValue) {
            imprintThresholdValue.textContent = v.toFixed(2);
          }
        }
      });
    }

    if (imprintShape) {
      SoundImprint.shape = imprintShape.value || SoundImprint.shape;
      imprintShape.addEventListener('change', function () {
        SoundImprint.shape = imprintShape.value;
      });
    }

    if (trailWidthCoeff) {
      TrailMapping.widthCoeff = parseFloat(trailWidthCoeff.value) || TrailMapping.widthCoeff;
      if (trailWidthCoeffValue) {
        trailWidthCoeffValue.textContent = TrailMapping.widthCoeff.toFixed(1);
      }
      trailWidthCoeff.addEventListener('input', function () {
        var v = parseFloat(trailWidthCoeff.value);
        if (!isNaN(v)) {
          TrailMapping.widthCoeff = v;
          if (trailWidthCoeffValue) {
            trailWidthCoeffValue.textContent = v.toFixed(1);
          }
        }
      });
    }

    if (trailHueRange) {
      TrailMapping.hueRange = parseInt(trailHueRange.value, 10) || TrailMapping.hueRange;
      if (trailHueRangeValue) {
        trailHueRangeValue.textContent = TrailMapping.hueRange + '°';
      }
      trailHueRange.addEventListener('input', function () {
        var v = parseInt(trailHueRange.value, 10);
        if (!isNaN(v)) {
          TrailMapping.hueRange = v;
          if (trailHueRangeValue) {
            trailHueRangeValue.textContent = v + '°';
          }
        }
      });
    }

    if (freqSensitivity) {
      TrailMapping.freqSensitivity = parseFloat(freqSensitivity.value) || TrailMapping.freqSensitivity;
      if (freqSensitivityValue) {
        freqSensitivityValue.textContent = TrailMapping.freqSensitivity.toFixed(1);
      }
      freqSensitivity.addEventListener('input', function () {
        var v = parseFloat(freqSensitivity.value);
        if (!isNaN(v)) {
          TrailMapping.freqSensitivity = v;
          if (freqSensitivityValue) {
            freqSensitivityValue.textContent = v.toFixed(1);
          }
        }
      });
    }

    if (rippleEnabled) {
      VolumeRipple.enabled = rippleEnabled.checked;
      rippleEnabled.addEventListener('change', function () {
        VolumeRipple.enabled = rippleEnabled.checked;
        if (!VolumeRipple.enabled) {
          VolumeRipple.reset();
        }
      });
    }

    if (rippleThreshold) {
      VolumeRipple.threshold = parseFloat(rippleThreshold.value) || VolumeRipple.threshold;
      if (rippleThresholdValue) {
        rippleThresholdValue.textContent = VolumeRipple.threshold.toFixed(2);
      }
      rippleThreshold.addEventListener('input', function () {
        var v = parseFloat(rippleThreshold.value);
        if (!isNaN(v)) {
          VolumeRipple.threshold = v;
          if (rippleThresholdValue) {
            rippleThresholdValue.textContent = v.toFixed(2);
          }
        }
      });
    }

    if (rippleBurst) {
      VolumeRipple.burstDelta = parseFloat(rippleBurst.value) || VolumeRipple.burstDelta;
      if (rippleBurstValue) {
        rippleBurstValue.textContent = VolumeRipple.burstDelta.toFixed(2);
      }
      rippleBurst.addEventListener('input', function () {
        var v = parseFloat(rippleBurst.value);
        if (!isNaN(v)) {
          VolumeRipple.burstDelta = v;
          if (rippleBurstValue) {
            rippleBurstValue.textContent = v.toFixed(2);
          }
        }
      });
    }

    if (spectrumMode) {
      SpectrumRenderer.displayMode = spectrumMode.value || SpectrumRenderer.displayMode;
      spectrumMode.addEventListener('change', function () {
        SpectrumRenderer.displayMode = spectrumMode.value;
        if (state.isRunning || SampleLibrary.activePlaybackCount > 0) {
          renderFrame();
        }
      });
    }

    if (soundToggle && soundPanel) {
      soundToggle.addEventListener('click', function () {
        var collapsed = soundPanel.classList.toggle('is-collapsed');
        soundToggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      });
    }
  }

  function bindControls() {
    btnStart.addEventListener('click', function () {
      if (!BrowserSupport.isSupported) {
        setStatus('请使用 Chrome 或 Edge 浏览器', 'error');
        return;
      }

      if (!state.micAuthorized) {
        authorizeAndStart();
        return;
      }

      if (!state.isRunning) {
        beginVisualization().catch(function () {
          setStatus('无法启动音频上下文，请重试', 'error');
        });
      }
    });

    btnStop.addEventListener('click', stopDoodle);

    btnClear.addEventListener('click', function () {
      clearTrail();
      if (state.isRunning) {
        renderFrame();
      } else {
        stopLoop();
        drawCanvasBackground();
      }
      setStatus('画布已清空（轨迹、声音印记与声纹历史已清除，波形/频谱继续）', 'success');
    });

    btnSave.addEventListener('click', saveArtwork);

    if (btnRecord) {
      btnRecord.addEventListener('click', function () {
        if (Recorder.recording) {
          stopRecording();
        } else {
          startRecording();
        }
      });
    }

    if (btnPlay) {
      btnPlay.addEventListener('click', function () {
        if (Playback.active) {
          stopPlayback();
        } else {
          startPlayback();
        }
      });
    }

    if (btnSaveRec) {
      btnSaveRec.addEventListener('click', saveRecording);
    }

    if (btnLoadRec && recFileInput) {
      btnLoadRec.addEventListener('click', function () {
        recFileInput.click();
      });
      recFileInput.addEventListener('change', onRecFileChange);
    }
  }

  /* --- 初始化 --- */
  function hidePageLoader() {
    pageLoader.classList.add('is-hidden');
    pageLoader.setAttribute('aria-busy', 'false');
  }

  function onPageReady() {
    resizeCanvas();
    hidePageLoader();

    if (BrowserSupport.isSupported) {
      setStatus('页面已就绪 · 点击「开始涂鸦」授权麦克风', '');
    }

    updateButtonStates();
  }

  var resizeTimer = null;
  function onWindowResize() {
    if (resizeTimer !== null) {
      window.clearTimeout(resizeTimer);
    }
    resizeTimer = window.setTimeout(function () {
      resizeTimer = null;
      resizeCanvas();
    }, 120);
  }

  function init() {
    initBrowserCompat();
    setupTheme();
    setupSoundImprintControls();
    setupSampleLibrary();
    bindControls();
    bindTrailEvents();
    window.addEventListener('resize', onWindowResize);
    setStatus('正在加载声音涂鸦画板…', '');
    window.setTimeout(onPageReady, 400);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.SoundDoodle = {
    AudioEngine: AudioEngine,
    WaveformRenderer: WaveformRenderer,
    SpectrumRenderer: SpectrumRenderer,
    SpectrumParticles: SpectrumParticles,
    VolumeRipple: VolumeRipple,
    SoundImprint: SoundImprint,
    SoundHistory: SoundHistory,
    TrailMapping: TrailMapping,
    AudioGlow: AudioGlow,
    SampleLibrary: SampleLibrary,
    BrowserSupport: BrowserSupport,
    clearTrail: function () {
      clearTrail();
      if (state.isRunning) {
        renderFrame();
      } else {
        drawCanvasBackground();
      }
    },
    getAverageVolume: function () {
      return AudioEngine.getAverageVolume();
    },
    getDominantFrequency: function () {
      return AudioEngine.getDominantFrequency();
    },
    getTimeDomainData: function () {
      return AudioEngine.getTimeDomainData();
    },
    getFrequencyData: function () {
      return AudioEngine.getFrequencyData();
    },
    setTheme: function (themeId) {
      applyTheme(themeId, true);
    },
    getTheme: function () {
      return currentTheme.id;
    },
    Recorder: Recorder,
    Playback: Playback,
    startRecording: startRecording,
    stopRecording: stopRecording,
    startPlayback: startPlayback,
    stopPlayback: stopPlayback,
    saveRecording: saveRecording
  };
})();
