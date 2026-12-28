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

	function boot() {
		scanDynlists(document);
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
