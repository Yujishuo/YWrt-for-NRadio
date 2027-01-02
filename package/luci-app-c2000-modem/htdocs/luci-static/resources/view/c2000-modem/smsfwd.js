'use strict';
'require view';
'require rpc';
'require poll';
'require uci';
'require ui';

var callFwdInfo = rpc.declare({
	object: 'c2000-modem',
	method: 'smsfwdinfo',
	expect: { }
});

var callFwdTest = rpc.declare({
	object: 'c2000-modem',
	method: 'smsfwdtest',
	expect: { }
});

var callFwdSwitch = rpc.declare({
	object: 'c2000-modem',
	method: 'smsfwdswitch',
	params: [ 'enable' ],
	expect: { }
});

var DEFAULT_TITLE = '';
var DEFAULT_DEVICE = 'C2000';
var FIXED_URL_CHANNELS = { meow: 1, pushplus: 1, serverchan: 1, wxpusher: 1 };
var DEFAULT_TEMPLATE = '发件人：{sender}\n时间：{time}\n内容：{text}';

var CHANNELS = [
	{
		id: 'wecom', label: '企业微信（群机器人）',
		fields: [
			{ k: 'url', label: 'Webhook 地址', req: true,
			  ph: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=...' }
		],
		hint: '企业微信群 → 群机器人 → 添加机器人，复制 Webhook 地址。'
	},
	{
		id: 'dingtalk', label: '钉钉（群机器人）',
		fields: [
			{ k: 'url', label: 'Webhook 地址', req: true,
			  ph: 'https://oapi.dingtalk.com/robot/send?access_token=...' }
		],
		hint: '钉钉群 → 智能群助手 → 添加机器人 → 自定义。安全设置请选「自定义关键词」，' +
			'并把关键词写进标题或模板（当前版本不支持加签），或使用 IP 白名单。'
	},
	{
		id: 'feishu', label: '飞书（群机器人）',
		fields: [
			{ k: 'url', label: 'Webhook 地址', req: true,
			  ph: 'https://open.feishu.cn/open-apis/bot/v2/hook/...' }
		],
		hint: '飞书群 → 设置 → 群机器人 → 添加机器人 → 自定义机器人，复制 Webhook 地址。'
	},
	{
		id: 'bark', label: 'Bark（iOS 推送）',
		fields: [
			{ k: 'token', label: '设备密钥 Key', req: true,
			  ph: 'Bark App 中显示的 Key' },
			{ k: 'url', label: '服务器地址（可选）',
			  ph: 'https://api.day.app' }
		],
		hint: '默认使用官方 api.day.app；自建 Bark 服务时填写服务器地址。'
	},
	{
		id: 'meow', label: 'Meow（喵推送）',
		fields: [
			{ k: 'token', label: '推送 Key（昵称）', req: true,
			  ph: '在 Meow App 中复制的 Key' }
		],
		hint: '地址固定为 https://api.chuckfang.com/<Key>，只需填 App 里显示的 Key（协议与 Bark 兼容）。'
	},
	{
		id: 'ntfy', label: 'ntfy',
		fields: [
			{ k: 'topic', label: '主题 Topic', req: true,
			  ph: '例如 c2000-sms-xxxx' },
			{ k: 'url', label: '服务器地址（可选）',
			  ph: 'https://ntfy.sh' },
			{ k: 'token', label: '访问令牌（可选）',
			  ph: 'tk_...' }
		],
		hint: '在 ntfy App 中订阅同一个主题即可收通知；公共服务器请使用难以猜测的主题名。'
	},
	{
		id: 'webhook', label: '通用 Webhook',
		fields: [
			{ k: 'url', label: 'Webhook 地址', req: true,
			  ph: 'https://example.com/hook' }
		],
		hint: '向该地址 POST JSON：{"event":"sms","title","sender","text","time","slot","device","content"}。'
	},
	{
		id: 'gotify', label: 'Gotify',
		fields: [
			{ k: 'url', label: '服务器地址', req: true,
			  ph: 'https://gotify.example.com' },
			{ k: 'token', label: '应用 Token', req: true,
			  ph: 'Axxxxxx' }
		],
		hint: '在 Gotify 中创建应用（App），用应用 Token 通过 X-Gotify-Key 头推送。'
	},
	{
		id: 'pushplus', label: 'PushPlus（推送加）',
		fields: [
			{ k: 'token', label: 'Token', req: true,
			  ph: '在 pushplus.plus 个人中心获取' },
			{ k: 'topic', label: '群组编码（可选）',
			  ph: '留空则一对一推送' }
		],
		hint: '地址固定为 https://www.pushplus.plus/send；关注公众号后在官网获取 Token，需要群组推送时再填群组编码。'
	},
	{
		id: 'serverchan', label: 'Server酱',
		fields: [
			{ k: 'token', label: 'SendKey', req: true,
			  ph: 'SCT...' }
		],
		hint: '地址固定为 https://sctapi.ftqq.com/<SendKey>.send；在 sct.ftqq.com 获取 SendKey。'
	},
	{
		id: 'wxpusher', label: 'WxPusher',
		fields: [
			{ k: 'token', label: 'appToken', req: true,
			  ph: 'AT_...' },
			{ k: 'uid', label: '接收者 UID（多个用逗号分隔）', req: true,
			  ph: 'UID_...' }
		],
		hint: '地址固定为 https://wxpusher.zjiecode.com/api/send/message；在 wxpusher.zjiecode.com 创建应用并关注应用，获取 appToken 和用户 UID。'
	}
];

function clearEl(el) {
	while (el.firstChild)
		el.removeChild(el.firstChild);
}

function notice(text, kind) {
	var warn = (kind === 'warn');
	return E('div', {
		'style': 'padding:10px 12px;border-radius:4px;margin-bottom:10px;' +
			'border:1px solid ' + (warn ? 'rgba(255,193,7,0.6)' : 'rgba(0,123,255,0.35)') + ';' +
			'background:' + (warn ? 'rgba(255,193,7,0.14)' : 'rgba(0,123,255,0.08)')
	}, text);
}

function channelById(id) {
	for (var i = 0; i < CHANNELS.length; i++)
		if (CHANNELS[i].id === id)
			return CHANNELS[i];
	return CHANNELS[0];
}

function fmtTime(sec) {
	if (!sec)
		return '—';
	var d = new Date(Number(sec) * 1000);
	function p(n) { return (n < 10 ? '0' : '') + n; }
	return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' +
		p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
}

function copyVals(v) {
	return {
		url: (v && v.url) || '',
		token: (v && v.token) || '',
		topic: (v && v.topic) || '',
		uid: (v && v.uid) || ''
	};
}

return view.extend({
	handleSaveApply: null,
	handleSave: null,
	handleReset: null,

	load: function() {
		return Promise.all([
			callFwdInfo().catch(function(e) {
				return { ok: false, msg: '读取短信转发配置失败：' + e, config: {}, state: {}, log: [] };
			}),
			uci.load('c2000-modem').catch(function() {})
		]).then(function(res) {
			var inf = res[0] || {};
			inf.bound_iccid = uci.get('c2000-modem', 'sms_fwd', 'iccid') || '';
			return inf;
		});
	},

	render: function(info) {
		var cfg = (info && info.config) || {};
		var curChId = channelById(cfg.channel || 'wecom').id;
		var state = {
			info: info || {},
			store: {},
			vals: copyVals(cfg),
			channel: curChId,
			saving: false,
			testing: false,
			boundIccid: (info && info.bound_iccid) || ''
		};

		state.store[curChId] = copyVals(cfg);

		var capBox = E('div', {});
		var formBox = E('div', {});
		var fieldsBox = E('div', {});
		var hintBox = E('div', {});
		var statusBox = E('div', {});
		var logBox = E('pre', {
			'style': 'margin:0;white-space:pre-wrap;word-break:break-all;font-family:monospace;font-size:12px'
		});

		var enableChk = E('input', { 'type': 'checkbox', 'id': 'c2000-smsfwd-enable' });
		enableChk.checked = Number(cfg.enable) === 1;

		var channelSel = E('select', { 'class': 'cbi-input-select', 'style': 'min-width:260px' });
		CHANNELS.forEach(function(ch) {
			channelSel.appendChild(E('option', { 'value': ch.id }, ch.label));
		});
		channelSel.value = state.channel;

		var devName = cfg.device || DEFAULT_DEVICE;
		var titleInput = E('input', {
			'type': 'text',
			'class': 'cbi-input-text',
			'style': 'width:100%;max-width:480px',
			'placeholder': '留空默认：来自' + devName + '的新短信'
		});
		titleInput.value = cfg.title || DEFAULT_TITLE;

		var tplInput = E('textarea', {
			'class': 'cbi-input-textarea',
			'rows': 4,
			'style': 'width:100%;max-width:680px'
		});
		tplInput.value = String(cfg.template || DEFAULT_TEMPLATE).replace(/\\n/g, '\n');

		var renderFields = function() {
			var ch = channelById(state.channel);

			clearEl(fieldsBox);
			clearEl(hintBox);
			ch.fields.forEach(function(f) {
				var inp = E('input', {
					'type': 'text',
					'class': 'cbi-input-text',
					'style': 'width:100%;max-width:680px',
					'placeholder': f.ph || '',
					'autocomplete': 'off',
					'spellcheck': 'false'
				});
				inp.value = state.vals[f.k] || '';
				inp.addEventListener('input', function() {
					state.vals[f.k] = inp.value;
					state.store[state.channel] = copyVals(state.vals);
				});
				fieldsBox.appendChild(E('div', { 'style': 'margin-bottom:8px' }, [
					E('div', { 'style': 'margin-bottom:4px' },
						f.label + (f.req ? ' *' : '')),
					inp
				]));
			});
			hintBox.appendChild(E('div', {
				'class': 'cbi-value-description',
				'style': 'margin-top:2px'
			}, ch.hint));
		};

		channelSel.addEventListener('change', function() {
			state.store[state.channel] = copyVals(state.vals);
			state.channel = channelSel.value;
			state.vals = copyVals(state.store[state.channel]);
			renderFields();
		});

		var validate = function(requireEnableFields) {
			var ch = channelById(state.channel);
			var missing = [];

			if (requireEnableFields || enableChk.checked) {
				ch.fields.forEach(function(f) {
					if (f.req && !(state.vals[f.k] || '').trim())
						missing.push(f.label);
				});
			}
			return missing;
		};

		var refreshStatus = function() {
			var inf = state.info || {};
			var c = inf.config || {};
			var st = inf.state || {};
			var rows = [];

			clearEl(statusBox);
			if (inf.ok === false) {
				statusBox.appendChild(notice(inf.msg || '读取状态失败', 'warn'));
				return;
			}
			rows.push([ '短信功能', Number(c.sms_enable) === 1 ? '已开启' : '未开启（转发不会生效）' ]);
			rows.push([ '转发开关', Number(c.enable) === 1 ? '已开启' : '已关闭' ]);
			rows.push([ '绑定 SIM 卡', state.boundIccid || '未绑定' ]);
			rows.push([ '转发渠道', channelById(c.channel || 'wecom').label ]);
			rows.push([ '最近检查', fmtTime(st.last_poll) ]);
			rows.push([ '最近成功', st.last_send_ok === 1 ? fmtTime(st.last_send) : '—' ]);
			rows.push([ '累计转发', String(st.sent_count || 0) + ' 条' ]);
			rows.push([ '失败次数', String(st.fail_count || 0) + ' 次' ]);
			rows.push([ '最近消息', st.last_msg || '—' ]);

			var errText = st.last_error || '无';
			rows.push([ '最近错误', E('span', {
				'style': st.last_error ? 'color:#c92a2a' : ''
			}, errText) ]);

			var tbl = E('table', { 'class': 'table' }, rows.map(function(r) {
				return E('tr', { 'class': 'tr' }, [
					E('td', { 'class': 'td left', 'style': 'width:120px;opacity:0.8' }, r[0]),
					E('td', { 'class': 'td left' }, r[1])
				]);
			}));
			statusBox.appendChild(tbl);

			var logs = (inf.log || []);
			logBox.textContent = logs.length ? logs.join('\n') : '暂无日志';
		};

		var refreshInfo = function(force) {
			return callFwdInfo().then(function(inf) {
				if (inf && inf.ok !== false) {
					return uci.load('c2000-modem').catch(function() {}).then(function() {
						inf.bound_iccid = uci.get('c2000-modem', 'sms_fwd', 'iccid') || '';
						state.info = inf;
						state.boundIccid = inf.bound_iccid;
						refreshStatus();
						return inf;
					});
				}
				return inf;
			}).catch(function() {});
		};

		var save = function(testAfter) {
			var ch = channelById(state.channel);
			var missing = validate(!!testAfter);

			if (missing.length) {
				ui.addNotification(null, E('p', {},
					'请先填写：' + missing.join('、')), 'warning');
				return Promise.reject(new Error('missing fields'));
			}
			if (state.saving)
				return Promise.reject(new Error('busy'));

			state.saving = true;
			saveBtn.disabled = true;
			testBtn.disabled = true;

			var tpl = tplInput.value.replace(/\r\n/g, '\n').replace(/\n/g, '\\n');
			if (!tpl.trim())
				tpl = DEFAULT_TEMPLATE.replace(/\n/g, '\\n');
			var title = titleInput.value.trim();
			var wantEn = !!enableChk.checked;
			var curEn = Number(((state.info || {}).config || {}).enable) === 1;

			return uci.load('c2000-modem').then(function() {
				if (!uci.get('c2000-modem', 'sms_fwd'))
					uci.add('c2000-modem', 'sms_fwd', 'sms_fwd');
				uci.set('c2000-modem', 'sms_fwd', 'channel', ch.id);
				uci.set('c2000-modem', 'sms_fwd', 'title', title);
				uci.set('c2000-modem', 'sms_fwd', 'template', tpl);
				uci.set('c2000-modem', 'sms_fwd', 'url', FIXED_URL_CHANNELS[ch.id] ? '' : (state.vals.url || '').trim());
				uci.set('c2000-modem', 'sms_fwd', 'token', (state.vals.token || '').trim());
				uci.set('c2000-modem', 'sms_fwd', 'topic', (state.vals.topic || '').trim());
				uci.set('c2000-modem', 'sms_fwd', 'uid', (state.vals.uid || '').trim());
				if (!uci.get('c2000-modem', 'sms_fwd', 'interval'))
					uci.set('c2000-modem', 'sms_fwd', 'interval', '20');
				return uci.save();
			}).then(function() {
				return uci.apply();
			}).then(function() {
				if (wantEn !== curEn) {
					return callFwdSwitch(wantEn ? '1' : '0').then(function(r) {
						if (!(r && r.ok === true))
							throw new Error((r && r.msg) || '切换短信转发开关失败');
					});
				}
			}).then(function() {
				return refreshInfo(true);
			}).catch(function(e) {
				ui.addNotification(null, E('p', {}, '保存失败：' + (e && e.message ? e.message : e)), 'error');
				return refreshInfo(true).catch(function() {}).then(function(inf) {
					enableChk.checked = Number(((inf || state.info || {}).config || {}).enable) === 1;
					throw e;
				});
			}).finally(function() {
				state.saving = false;
				saveBtn.disabled = false;
				testBtn.disabled = false;
			});
		};

		var saveBtn = E('button', {
			'class': 'btn cbi-button cbi-button-apply',
			'style': 'margin-right:8px',
			'click': function() {
				save(false).then(function() {
					ui.addTimeLimitedNotification(null, E('p', {}, '已保存'), 5000, 'info');
				}).catch(function() {});
			}
		}, '保存');

		var testBtn = E('button', {
			'class': 'btn cbi-button cbi-button-action',
			'click': function() {
				if (state.testing)
					return;
				state.testing = true;
				testBtn.disabled = true;
				save(true).then(function() {
					return callFwdTest();
				}).then(function(r) {
					if (r && r.ok === true) {
						ui.addTimeLimitedNotification(null, E('p', {},
							'测试消息已发送：' + (r.msg || '成功')), 6000, 'info');
					} else {
						ui.addNotification(null, E('p', {},
							'测试发送失败：' + ((r && r.msg) || '未知错误')), 'error');
					}
					return refreshInfo(true);
				}).catch(function() {}).finally(function() {
					state.testing = false;
					testBtn.disabled = false;
				});
			}
		}, '保存并发送测试');

		var buildForm = function() {
			clearEl(formBox);
			renderFields();

			var smsOk = Number(cfg.sms_enable) === 1;

			if (!smsOk) {
				formBox.appendChild(E('div', { 'class': 'cbi-section' }, [
					notice('短信功能当前未开启，转发不会生效。请先到「服务 → 短信」开启短信功能。', 'warn')
				]));
			}

			formBox.appendChild(E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, '转发设置'),
				E('div', { 'style': 'margin-bottom:12px' }, [
					E('label', {
						'style': 'display:flex;align-items:center;gap:8px;cursor:pointer;font-weight:bold'
					}, [ enableChk, '开启短信转发' ]),
					E('div', { 'class': 'cbi-value-description', 'style': 'margin-top:4px' },
						'开启后，收到的新短信会立即推送到下方配置的渠道；首次开启只记录已有短信，不补发历史。' +
						'开启时会把当前 SIM 卡的 ICCID 绑定到本机（保存在 ROM）：之后识别到同一张卡会自动开启，' +
						'换卡（ICCID 不一致）会自动关闭；手动关闭则解除绑定。')
				]),
				E('div', { 'style': 'margin-bottom:10px' }, [
					E('div', { 'style': 'margin-bottom:4px' }, '转发渠道'),
					channelSel,
					hintBox
				]),
				E('div', {}, fieldsBox),
				E('div', { 'style': 'margin-bottom:10px' }, [
					E('div', { 'style': 'margin-bottom:4px' }, '通知标题'),
					titleInput,
					E('div', { 'class': 'cbi-value-description', 'style': 'margin-top:3px' },
						'留空则使用「来自' + devName + '的新短信」。支持占位符：{sender} {text} {time} {slot} {device} {title}')
				]),
				E('div', { 'style': 'margin-bottom:10px' }, [
					E('div', { 'style': 'margin-bottom:4px' }, '内容模板'),
					tplInput,
					E('div', { 'class': 'cbi-value-description', 'style': 'margin-top:3px' },
						'换行直接回车即可；支持占位符：{title} {sender} {text} {time} {slot} {device}。' +
						'企业微信/钉钉/飞书会把标题和内容合并为一条文本消息。')
				]),
				E('div', { 'style': 'margin-top:12px' }, [ saveBtn, testBtn ])
			]));

			formBox.appendChild(E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, '运行状态'),
				statusBox
			]));

			formBox.appendChild(E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, '转发日志'),
				logBox
			]));
		};

		clearEl(capBox);
		capBox.appendChild(E('h2', {}, '短信转发'));
		buildForm();
		refreshStatus();

		poll.add(function() {
			return refreshInfo(false);
		}, 10);

		return E('div', {}, [ capBox, formBox ]);
	}
});
