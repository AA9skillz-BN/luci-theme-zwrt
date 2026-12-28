/* SPDX-License-Identifier: MIT */
/* ZWRT UI Enhancements — Toast Feedback, DynamicList Inline Actions & Sticky Save Bar */

(function () {
	'use strict';

	/* ==================== Toast Notifications ==================== */
	function ensureToastStack() {
		var stack = document.getElementById('zw-toast-stack');
		if (!stack && document.body) {
			stack = document.createElement('div');
			stack.id = 'zw-toast-stack';
			stack.className = 'zw-toast-stack';
			stack.setAttribute('aria-live', 'polite');
			document.body.appendChild(stack);
		}
		return stack;
	}

	window.zwToast = function (message, kind) {
		var stack = ensureToastStack();
		if (!stack || !message) return;
		var toast = document.createElement('div');
		toast.className = 'zw-toast' + (kind ? ' is-' + kind : '');

		var dot = document.createElement('span');
		dot.className = 'zw-toast-dot';
		var txt = document.createElement('span');
		txt.textContent = String(message);

		toast.appendChild(dot);
		toast.appendChild(txt);
		stack.appendChild(toast);

		window.setTimeout(function () {
			toast.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
			toast.style.opacity = '0';
			toast.style.transform = 'translateY(6px)';
			window.setTimeout(function () {
				if (toast.parentNode) toast.parentNode.removeChild(toast);
			}, 220);
		}, 2800);
	};

	/* ==================== Sticky Unsaved Changes Bar ==================== */
	var localDirty = false;

	function hasUciIndicator() {
		var ind = document.getElementById('indicators');
		return !!(ind && ind.querySelector('[data-indicator="uci-changes"]'));
	}

	function enhanceStickyActionBar(bar) {
		if (!bar || bar.classList.contains('zw-sticky-actions')) return;
		if (bar.closest('#modal_overlay') || (bar.parentElement && bar.parentElement.closest('.cbi-page-actions')))
			return;
		var hasSaveBtn = bar.querySelector('.cbi-button-apply, .cbi-button-save, input[name="cbi.apply"], input[name="cbi.save"]');
		if (!hasSaveBtn) return;

		bar.classList.add('zw-sticky-actions');
		if (!bar.querySelector('.zw-unsaved-pill')) {
			var pill = document.createElement('span');
			pill.className = 'zw-unsaved-pill';
			pill.setAttribute('aria-live', 'polite');
			pill.hidden = true;

			var dot = document.createElement('span');
			dot.className = 'zw-unsaved-dot';
			dot.setAttribute('aria-hidden', 'true');

			var lbl = document.createElement('span');
			lbl.textContent = '有未保存更改';

			pill.appendChild(dot);
			pill.appendChild(lbl);
			bar.insertBefore(pill, bar.firstChild);
		}
	}

	function scanStickyActions(root) {
		var view = document.getElementById('zw-view');
		if (!view) return;
		var scope = (root && root.querySelectorAll) ? root : view;
		var bars = scope.querySelectorAll('.cbi-page-actions');
		for (var i = 0; i < bars.length; i++)
			enhanceStickyActionBar(bars[i]);
		if (document.body)
			document.body.classList.toggle('zw-has-sticky-bar', !!view.querySelector('.zw-sticky-actions'));
	}

	function syncDirtyState() {
		var dirty = localDirty || hasUciIndicator();
		if (document.body)
			document.body.classList.toggle('zw-has-unsaved', dirty);
		var pills = document.querySelectorAll('.zw-sticky-actions > .zw-unsaved-pill');
		for (var i = 0; i < pills.length; i++)
			pills[i].hidden = !dirty;
	}

	function initStickySaveTracker() {
		scanStickyActions(document);
		syncDirtyState();

		var view = document.getElementById('zw-view');
		if (view) {
			var onFieldEdit = function (ev) {
				var t = ev.target;
				if (!t || !t.closest) return;
				if (t.classList && t.classList.contains('cbi-section-filter')) return;
				if (t.closest('#modal_overlay') || t.closest('.zw-cmd-dialog')) return;
				if (view.querySelector('.zw-sticky-actions') && (t.closest('.cbi-map') || t.closest('form'))) {
					localDirty = true;
					syncDirtyState();
				}
			};
			view.addEventListener('change', onFieldEdit, true);
			view.addEventListener('input', onFieldEdit, true);
			view.addEventListener('click', function (ev) {
				var btn = ev.target && ev.target.closest && ev.target.closest('.zw-sticky-actions .cbi-button-reset');
				if (btn) {
					localDirty = false;
					window.setTimeout(syncDirtyState, 60);
				}
			}, true);
		}

		var ind = document.getElementById('indicators');
		if (ind && window.MutationObserver) {
			var indObs = new MutationObserver(syncDirtyState);
			indObs.observe(ind, { childList: true, subtree: true, attributes: true });
		}
	}

	document.addEventListener('uci-applied', function () {
		localDirty = false;
		syncDirtyState();
		window.zwToast('配置已成功保存并应用', 'ok');
	});

	document.addEventListener('uci-reverted', function () {
		localDirty = false;
		syncDirtyState();
		window.zwToast('未保存的更改已撤销', 'warn');
	});

	/* ==================== DynamicList Inline Actions ==================== */
	function enhanceDynlistItem(item) {
		if (!item || item.classList.contains('zw-dyn-enhanced') || item.classList.contains('add-item'))
			return;
		item.classList.add('zw-dyn-enhanced');

		var actions = document.createElement('span');
		actions.className = 'zw-dyn-actions';

		var editBtn = document.createElement('button');
		editBtn.type = 'button';
		editBtn.className = 'zw-dyn-btn';
		editBtn.textContent = '编辑';
		editBtn.addEventListener('click', function (ev) {
			ev.stopPropagation();
			ev.preventDefault();
			var span = item.querySelector('span');
			var cur = span ? span.textContent : '';
			var list = item.closest('.cbi-dynlist');
			var addInput = list && list.querySelector('.add-item input');
			if (addInput) {
				addInput.value = cur;
				addInput.focus();
				item.click();
			}
		});

		var delBtn = document.createElement('button');
		delBtn.type = 'button';
		delBtn.className = 'zw-dyn-btn is-del';
		delBtn.textContent = '删除';
		delBtn.addEventListener('click', function (ev) {
			ev.stopPropagation();
			ev.preventDefault();
			item.click();
		});

		actions.appendChild(editBtn);
		actions.appendChild(delBtn);
		item.appendChild(actions);
	}

	function scanDynlists(root) {
		var scope = root || document;
		if (!scope.querySelectorAll) return;
		var items = scope.querySelectorAll('.cbi-dynlist > .item:not(.zw-dyn-enhanced)');
		for (var i = 0; i < items.length; i++)
			enhanceDynlistItem(items[i]);
	}

	/* ==================== Floating Back-to-Top Button ==================== */
	function initBackToTop() {
		var btn = document.getElementById('zw-backtop');
		if (!btn) return;
		var ticking = false;
		var sync = function () {
			ticking = false;
			var y = window.scrollY || document.documentElement.scrollTop || 0;
			var show = y > 360;
			btn.classList.toggle('is-visible', show);
			btn.setAttribute('aria-hidden', show ? 'false' : 'true');
			btn.setAttribute('tabindex', show ? '0' : '-1');
		};
		window.addEventListener('scroll', function () {
			if (!ticking) {
				ticking = true;
				requestAnimationFrame(sync);
			}
		}, { passive: true });
		btn.addEventListener('click', function () {
			var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
			window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
		});
		sync();
	}

	/* ==================== Shared Motion Activity Scheduler & Restrained 3D Tilt ==================== */
	function safeMatchMedia(query) {
		try {
			return (typeof window.matchMedia === 'function') ? window.matchMedia(query) : null;
		} catch (e) {
			return null;
		}
	}

	function getMotionProfile() {
		var reducedMql = safeMatchMedia('(prefers-reduced-motion: reduce)');
		var coarseMql = safeMatchMedia('(pointer: coarse)');
		var reduced = !!(reducedMql && reducedMql.matches);
		var coarse = !!(coarseMql && coarseMql.matches);
		var rootEl = document.documentElement;
		var auroraOff = !!(rootEl && rootEl.getAttribute && rootEl.getAttribute('data-aurora-motion') === 'off');
		var ambientOff = reduced || auroraOff;
		var hidden = (document.visibilityState === 'hidden');
		var dpr = Number(window.devicePixelRatio || 1);
		if (!isFinite(dpr) || dpr < 1) dpr = 1;
		return {
			reduced: reduced,
			auroraOff: auroraOff,
			ambientOff: ambientOff,
			coarse: coarse,
			hidden: hidden,
			fps: ambientOff ? 0 : (coarse ? 24 : 60),
			maxDpr: coarse ? 1 : Math.min(2, dpr),
			densityScale: ambientOff ? 0 : (coarse ? 0.4 : 1.0),
			allowTilt: !ambientOff && !coarse
		};
	}

	function bindMqlChange(mql, fn) {
		if (!mql || !fn) return function () {};
		if (typeof mql.addEventListener === 'function') {
			mql.addEventListener('change', fn);
			return function () { mql.removeEventListener('change', fn); };
		}
		if (typeof mql.addListener === 'function') {
			mql.addListener(fn);
			return function () { if (typeof mql.removeListener === 'function') mql.removeListener(fn); };
		}
		return function () {};
	}

	function observeMotion(el, onChange, opts) {
		var o = opts || {};
		var inView = true;
		var manualPaused = !!o.paused;
		var lowPower = !!o.lowPower;
		var destroyed = false;
		var lastKey = '';

		function buildState() {
			var p = getMotionProfile();
			var active = inView && !p.hidden && !p.ambientOff && !manualPaused && !lowPower;
			return {
				active: active,
				inView: inView,
				hidden: p.hidden,
				reduced: p.reduced,
				auroraOff: p.auroraOff,
				ambientOff: p.ambientOff,
				coarse: p.coarse,
				manualPaused: manualPaused,
				lowPower: lowPower,
				fps: p.fps,
				maxDpr: p.maxDpr,
				densityScale: p.densityScale,
				allowTilt: p.allowTilt && !lowPower
			};
		}

		function emit(force) {
			if (destroyed) return;
			var st = buildState();
			var key = [
				st.active, st.inView, st.hidden, st.reduced, st.auroraOff,
				st.coarse, st.manualPaused, st.lowPower, st.fps, st.maxDpr
			].join('|');
			if (!force && key === lastKey) return;
			lastKey = key;
			if (typeof onChange === 'function') onChange(st);
		}

		var io = null;
		if (el && typeof IntersectionObserver === 'function') {
			try {
				io = new IntersectionObserver(function (entries) {
					if (destroyed || !entries || !entries.length) return;
					var entry = entries[entries.length - 1];
					inView = !!(entry && entry.isIntersecting);
					emit(false);
				}, { threshold: 0.02 });
				io.observe(el);
			} catch (e) {
				io = null;
				inView = true;
			}
		}

		var onVis = function () { emit(false); };
		document.addEventListener('visibilitychange', onVis);

		var unbindReduced = bindMqlChange(safeMatchMedia('(prefers-reduced-motion: reduce)'), onVis);
		var unbindCoarse = bindMqlChange(safeMatchMedia('(pointer: coarse)'), onVis);

		var rootMo = null;
		if (document.documentElement && typeof MutationObserver === 'function') {
			try {
				rootMo = new MutationObserver(function () { emit(false); });
				rootMo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-aurora-motion'] });
			} catch (e) {
				rootMo = null;
			}
		}

		emit(true);

		return {
			setPaused: function (paused) {
				manualPaused = !!paused;
				emit(false);
			},
			setLowPower: function (lp) {
				lowPower = !!lp;
				emit(false);
			},
			getState: function () {
				return buildState();
			},
			destroy: function () {
				if (destroyed) return;
				destroyed = true;
				if (io) { try { io.disconnect(); } catch (e) {} io = null; }
				if (rootMo) { try { rootMo.disconnect(); } catch (e) {} rootMo = null; }
				document.removeEventListener('visibilitychange', onVis);
				unbindReduced();
				unbindCoarse();
			}
		};
	}

	function bindTilt(el, opts) {
		if (!el) return { setDisabled: function () {}, reset: function () {}, destroy: function () {} };
		if (el._zwTiltHandle && typeof el._zwTiltHandle.destroy === 'function')
			el._zwTiltHandle.destroy();
		var o = opts || {};
		var maxDeg = (o.maxDeg != null && isFinite(Number(o.maxDeg))) ? Number(o.maxDeg) : 3;
		var perspective = (o.perspective != null && isFinite(Number(o.perspective))) ? Number(o.perspective) : 900;
		var disabled = !!o.disabled;
		var destroyed = false;
		var rafId = 0;
		var pending = null;

		function cancelFrame() {
			if (rafId) {
				if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
				rafId = 0;
			}
			pending = null;
		}

		function reset() {
			cancelFrame();
			if (el.style) {
				el.style.transform = '';
				if (typeof el.style.removeProperty === 'function') {
					el.style.removeProperty('--zw-glare-x');
					el.style.removeProperty('--zw-glare-y');
				}
			}
			if (el.classList) el.classList.remove('zw-tilt-active');
		}

		function applyFrame() {
			rafId = 0;
			if (destroyed || !pending) return;
			if (disabled || !getMotionProfile().allowTilt) {
				reset();
				return;
			}
			var rx = pending.rx;
			var ry = pending.ry;
			var gx = pending.gx;
			var gy = pending.gy;
			pending = null;
			if (el.style) {
				el.style.transform = 'perspective(' + perspective + 'px) rotateX(' + rx.toFixed(2) + 'deg) rotateY(' + ry.toFixed(2) + 'deg)';
				if (typeof el.style.setProperty === 'function') {
					el.style.setProperty('--zw-glare-x', gx.toFixed(1) + '%');
					el.style.setProperty('--zw-glare-y', gy.toFixed(1) + '%');
				}
			}
			if (el.classList) el.classList.add('zw-tilt-active');
		}

		function onMove(ev) {
			if (destroyed || disabled) return;
			if (ev && ev.pointerType === 'touch') return;
			if (!getMotionProfile().allowTilt) {
				reset();
				return;
			}
			if (typeof el.getBoundingClientRect !== 'function') return;
			var rect = el.getBoundingClientRect();
			if (!rect || rect.width <= 0 || rect.height <= 0) return;
			var nx = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
			var ny = ((ev.clientY - rect.top) / rect.height) * 2 - 1;
			nx = Math.max(-1, Math.min(1, nx));
			ny = Math.max(-1, Math.min(1, ny));
			pending = {
				rx: -ny * maxDeg,
				ry: nx * maxDeg,
				gx: (nx * 0.5 + 0.5) * 100,
				gy: (ny * 0.5 + 0.5) * 100
			};
			if (!rafId) {
				if (typeof requestAnimationFrame === 'function')
					rafId = requestAnimationFrame(applyFrame);
				else
					applyFrame();
			}
		}

		function onLeave() {
			reset();
		}

		el.addEventListener('pointermove', onMove, { passive: true });
		el.addEventListener('pointerleave', onLeave);
		el.addEventListener('pointercancel', onLeave);

		var handle = {
			setDisabled: function (flag) {
				disabled = !!flag;
				if (disabled) reset();
			},
			reset: reset,
			destroy: function () {
				if (destroyed) return;
				destroyed = true;
				reset();
				el.removeEventListener('pointermove', onMove);
				el.removeEventListener('pointerleave', onLeave);
				el.removeEventListener('pointercancel', onLeave);
				if (el._zwTiltHandle === handle) delete el._zwTiltHandle;
			}
		};
		el._zwTiltHandle = handle;
		return handle;
	}

	function scanTiltNodes(root) {
		var scope = root || document;
		if (!scope.querySelectorAll) return;
		var els = [];
		if (scope.nodeType === 1 && scope.getAttribute && scope.getAttribute('data-zw-tilt') != null)
			els.push(scope);
		var found = scope.querySelectorAll('[data-zw-tilt]');
		for (var i = 0; i < found.length; i++) els.push(found[i]);
		for (var j = 0; j < els.length; j++) {
			var el = els[j];
			if (!el || el._zwTiltHandle) continue;
			var mode = el.getAttribute ? el.getAttribute('data-zw-tilt') : '';
			bindTilt(el, { maxDeg: mode === 'subtle' ? 2.2 : 3 });
		}
	}

	window.zwrtMotion = {
		getProfile: getMotionProfile,
		observe: observeMotion,
		bindTilt: bindTilt
	};

	function boot() {
		scanDynlists(document);
		scanTiltNodes(document);
		initStickySaveTracker();
		initBackToTop();
		if (window.MutationObserver && document.body) {
			var pendingNodes = [];
			var rafQueued = false;
			var flushMutations = function () {
				rafQueued = false;
				var nodes = pendingNodes;
				pendingNodes = [];
				var needStickyScan = false;
				for (var i = 0; i < nodes.length; i++) {
					var node = nodes[i];
					if (!node || !node.isConnected) continue;
					if (node.classList && node.classList.contains('item') && node.parentNode && node.parentNode.classList && node.parentNode.classList.contains('cbi-dynlist'))
						enhanceDynlistItem(node);
					else
						scanDynlists(node);
					scanTiltNodes(node);
					if ((node.classList && node.classList.contains('cbi-page-actions')) || (node.querySelector && node.querySelector('.cbi-page-actions')))
						needStickyScan = true;
				}
				if (needStickyScan) {
					scanStickyActions(document);
					syncDirtyState();
				}
			};
			var obs = new MutationObserver(function (mutations) {
				for (var i = 0; i < mutations.length; i++) {
					var added = mutations[i].addedNodes;
					for (var j = 0; j < added.length; j++) {
						if (added[j] && added[j].nodeType === 1)
							pendingNodes.push(added[j]);
					}
				}
				if (pendingNodes.length && !rafQueued) {
					rafQueued = true;
					if (typeof window.requestAnimationFrame === 'function')
						window.requestAnimationFrame(flushMutations);
					else
						window.setTimeout(flushMutations, 16);
				}
			});
			obs.observe(document.body, { childList: true, subtree: true });
		}
	}

	if (document.readyState === 'loading')
		document.addEventListener('DOMContentLoaded', boot);
	else
		boot();
})();
