'use strict';
'require view';
'require form';
'require udx';
'require sy108ca';

return view.extend({
    load : function() {
        return udx.getStatus();
    },
    render : function(initial) {
        var current = initial.cellular || {}, choices = {
            auto : [ 'nr_lte', 'sa_nsa' ],
            sa : [ 'nr_only', 'sa_only' ],
            nsa : [ 'nr_lte', 'nsa_only' ],
            lte : [ 'lte_only', 'sa_nsa' ],
            all : [ 'nr_lte_wcdma_gsm', 'sa_nsa' ]
        };
        function selectedMode(c) {
            return c.mode === 'lte_only'                         ? 'lte'
                   : c.mode === 'nr_only'                        ? 'sa'
                   : c.mode === 'nr_lte_wcdma_gsm'               ? 'all'
                   : (c.nr_capability || {}).mode === 'nsa_only' ? 'nsa'
                                                                 : 'auto';
        }
        var m = new form.JSONMap({
            main : {
                airplane : current.radio_enabled === false ? '1' : '0',
                data : current.automatic_connect ? '1' : '0',
                roaming : current.roaming_allowed ? '1' : '0',
                slot : String(
                    (current.physical_sim || {}).slot == null ? '' : current.physical_sim.slot),
                mode : selectedMode(current)
            }
        },
                                 _('Overview and network control'));
        var s = m.section(form.NamedSection, 'main', 'main', _('Network control'));
        s.anonymous = true;
        var airplane = s.option(form.Flag, 'airplane', _('Airplane mode'));
        var data = s.option(form.Flag, 'data', _('Mobile data'));
        var roaming = s.option(form.Flag, 'roaming', _('Data roaming'));
        var slot = s.option(form.ListValue, 'slot', _('SIM slot'));
        var physical = current.physical_sim || {}, slots = physical.slots || [];
        var activeSlot = slots.find(function(x) {
            return x.slot === physical.slot;
        });
        slot.readonly = !activeSlot || !activeSlot.switch_supported;
        slots
            .filter(function(x) {
                return x.switch_supported || x.slot === physical.slot;
            })
            .forEach(function(x) {
                slot.value(String(x.slot), 'SIM ' + (x.slot + 1));
            });
        if (physical.slot == null)
            slot.value('', '—');
        var mode = s.option(form.ListValue, 'mode', _('Network mode'));
        mode.value('auto', _('5G / 4G automatic (SA + NSA)'));
        mode.value('sa', _('5G SA only'));
        mode.value('nsa', _('5G NSA'));
        mode.value('lte', _('4G LTE only'));
        mode.value('all', _('5G / 4G / 3G / 2G automatic'));
        var apply = s.option(form.Button, '_apply', _('Apply network settings'));
        apply.inputstyle = 'apply';
        apply.inputtitle = _('Apply');
        apply.onclick = function() {
            return udx.notify(function() {
                return m.parse().then(function() {
                    var enabled = airplane.formvalue('main') !== '1',
                        wanted = data.formvalue('main') === '1',
                        roam = roaming.formvalue('main') === '1';
                    var target = choices[mode.formvalue('main')],
                        targetSlot = slot.readonly ? null : Number(slot.formvalue('main'));
                    if (targetSlot != null && !(current.physical_sim.slots || []).some(function(x) {
                            return x.slot === targetSlot && x.switch_supported;
                        }))
                        throw new Error(_('SIM slot'));
                    return udx.execute('policy', {automatic_connect : wanted, roaming : roam})
                        .then(function() {
                            return udx.execute('radio', {enabled : enabled});
                        })
                        .then(function() {
                            if (targetSlot != null &&
                                (current.physical_sim || {}).slot !== targetSlot)
                                return udx.execute('physical_slot', {slot : targetSlot});
                        })
                        .then(function() {
                            if (current.mode !== target[0] ||
                                (current.nr_capability || {}).mode !== target[1])
                                return udx.execute('network_configure',
                                                   {mode : target[0], nr_capability : target[1]});
                        })
                        .then(function() {
                            return udx.execute(wanted && enabled ? 'connect' : 'disconnect',
                                               wanted && enabled ? {automatic : false} : {});
                        });
                });
            });
        };
        var reset = s.option(form.Button, '_restart', _('Restart modem'));
        reset.inputtitle = _('Restart modem');
        reset.inputstyle = 'reset';
        reset.readonly = true;
        reset.description = _('Modem reset is not supported in this version.');
        var refresh = s.option(form.Button, '_refresh', _('Refresh network information'));
        refresh.inputtitle = _('Refresh');
        refresh.onclick = function() {
            return udx.notify(function() {
                return udx.execute('modem_info', {})
                    .then(function() {
                        return udx.execute('radio_options', {});
                    })
                    .then(function() {
                        return udx.execute('cells_refresh', {});
                    });
            });
        };
        function cell(d) {
            return ((d.cellular || {}).cells || [])
                       .filter(function(x) {
                           return x.serving;
                       })
                       .sort(function(a) {
                           return a.rat === 'nr' ? -1 : 1;
                       })[0] ||
                   {};
        }
        function c(d) {
            return d.cellular || {};
        }
        function qos(d, field) {
            var n = (c(d).qos || {})[field];
            return n == null ? null : n / 1000;
        }
        var brands = {
            china_mobile : _('China Mobile'),
            china_unicom : _('China Unicom'),
            china_telecom : _('China Telecom'),
            china_broadnet : _('China Broadnet')
        };
        var states = {
            pdp_active : _('Connected'),
            idle : _('Disconnected'),
            uncertain : _('Status uncertain'),
            waiting_sim : _('Waiting for SIM'),
            waiting_radio : _('Waiting for radio'),
            waiting_registration : _('Searching for network'),
            waiting_attachment : _('Waiting for packet attachment'),
            connecting : _('Connecting')
        };
        var network = udx.table(_('Detailed connection information'), [
            [
                _('Operator'),
                function(d) {
                    return operatorName(d);
                }
            ],
            [
                _('SIM status'),
                function(d) {
                    return (c(d).sim || {}).state;
                }
            ],
            [
                _('Active SIM'),
                function(d) {
                    var n = (c(d).physical_sim || {}).slot;
                    return n == null ? null : 'SIM ' + (n + 1);
                }
            ],
            [
                _('Radio'),
                function(d) {
                    return c(d).cfun === 1                    ? _('On')
                           : [ 0, 4 ].indexOf(c(d).cfun) >= 0 ? _('Off')
                                                              : null;
                }
            ],
            [
                _('Data connection'),
                function(d) {
                    return states[c(d).state] || c(d).state;
                }
            ],
            [
                _('Configured network mode'),
                function(d) {
                    return ((c(d).mode_choices || {})[c(d).mode] || {}).label || c(d).mode;
                }
            ],
            [
                _('Band'),
                function(d) {
                    var x = cell(d);
                    return x.band || x.band_candidates;
                }
            ],
            [
                'ARFCN',
                function(d) {
                    return cell(d).arfcn;
                }
            ],
            [
                'PCI',
                function(d) {
                    return cell(d).pci;
                }
            ],
            [
                'RSRP',
                function(d) {
                    return cell(d).rsrp;
                },
                ' dBm'
            ],
            [
                'RSRQ',
                function(d) {
                    return cell(d).rsrq;
                },
                ' dB'
            ],
            [
                'SINR',
                function(d) {
                    return cell(d).sinr;
                },
                ' dB'
            ],
            [
                'TAC',
                function(d) {
                    return cell(d).tac;
                }
            ],
            [
                'Cell ID',
                function(d) {
                    return cell(d).cell_id;
                }
            ],
            [
                _('Bandwidth'),
                function(d) {
                    return cell(d).bandwidth_mhz;
                },
                ' MHz'
            ],
            [
                _('AMBR downlink'),
                function(d) {
                    return qos(d, 'ambr_downlink_kbps');
                },
                ' Mbps'
            ],
            [
                _('AMBR uplink'),
                function(d) {
                    return qos(d, 'ambr_uplink_kbps');
                },
                ' Mbps'
            ],
            [
                _('MBR downlink'),
                function(d) {
                    return qos(d, 'mbr_downlink_kbps');
                },
                ' Mbps'
            ],
            [
                _('MBR uplink'),
                function(d) {
                    return qos(d, 'mbr_uplink_kbps');
                },
                ' Mbps'
            ],
            [
                _('GBR downlink'),
                function(d) {
                    return qos(d, 'gbr_downlink_kbps');
                },
                ' Mbps'
            ],
            [
                _('GBR uplink'),
                function(d) {
                    return qos(d, 'gbr_uplink_kbps');
                },
                ' Mbps'
            ],
            [
                'IPv4',
                function(d) {
                    return (c(d).data_session || {}).ipv4;
                }
            ],
            [
                'IPv6',
                function(d) {
                    var a = (d.cellular_kernel || {}).ipv6_global_addresses;
                    return a && a.map(function(x) {
                        return x.address || x;
                    });
                }
            ],
            [
                _('Last error'),
                function(d) {
                    return c(d).last_error || _('None');
                }
            ]
        ]);
        // The compact view consumes the existing two pollers; no extra modem RPCs.
        function operatorName(d) {
            var op = c(d).operator || {};
            var name = brands[op.brand] || brands[op.home_brand] || op.name;
            if (String(op.plmn) === '50218' && (!name || String(name) === '50218'))
                name = 'U Mobile';
            return op.plmn ? (name && String(name) !== String(op.plmn) ? name + ' (' + op.plmn + ')' : String(op.plmn)) : name;
        }
        function display(value, suffix) {
            return value == null || value === '' ? '—' : String(value) + (suffix || '');
        }
        var values = {}, gauges = {};
        function value(key, cls) {
            return values[key] = E('span', {class:cls || 's4-value'}, ['—']);
        }
        function fact(key, label) {
            return E('div',{class:'s4-fact'},[E('span',{class:'s4-muted'},[label]), value(key)]);
        }
        function signal(key, label, unit) {
            var bar = gauges[key] = E('span',{class:'s4-fill'});
            return E('div',{class:'s4-signal'},[
                E('div',{class:'s4-signal-head'},[E('span',{class:'s4-muted'},[label]), value(key)]),
                E('div',{class:'s4-track','aria-hidden':'true'},[bar])
            ]);
        }
        function set(key,v) { values[key].textContent = display(v); }
        function setSignal(key,v,unit,min,max) {
            set(key,display(v,unit));
            var valid = Number.isFinite(v);
            var pct = valid ? Math.max(0,Math.min(100,(v-min)/(max-min)*100)) : 0;
            gauges[key].style.width = (valid ? Math.max(2,pct) : 0)+'%';
            gauges[key].style.backgroundColor = pct >= 65 ? '#159a87' : pct >= 35 ? '#d19a38' : '#dc6666';
        }
        var carrierList = E('tbody');
        var matrixNote = E('div',{class:'s4-muted s4-note'},[_('Waiting for carrier data')]);
        var summaryActions = E('div',{class:'s4-actions'});
        var connection = value('connection','s4-status');
        var dashboard = E('section',{class:'s4-dashboard'},[
            E('div',{class:'s4-top'},[
                E('div',{},[E('div',{class:'s4-eyebrow'},[_('MOBILE NETWORK')]),value('operator','s4-operator'),
                    E('div',{class:'s4-muted'},[value('rat','s4-inline'),' · ',value('sim','s4-inline')])]),
                E('div',{class:'s4-topright'},[connection,E('div',{class:'s4-muted'},[value('category','s4-inline'),' · CA ',value('ca','s4-inline')])])
            ]),
            E('div',{class:'s4-columns'},[
                E('section',{class:'s4-panel'},[
                    E('div',{class:'s4-panel-head'},[E('h3',{},[_('Serving signal')]),value('cell','s4-muted s4-cell')]),
                    E('div',{class:'s4-signals'},[signal('rsrp','RSRP'),signal('rsrq','RSRQ'),signal('sinr','SINR')]),
                    E('div',{class:'s4-facts'},[fact('nr',_('5G registration')),fact('configured',_('Configured mode'))])
                ]),
                E('section',{class:'s4-panel'},[
                    E('div',{class:'s4-panel-head'},[E('h3',{},[_('Reported carriers')]),summaryActions]),
                    E('div',{class:'s4-table-wrap'},[E('table',{class:'s4-table'},[
                        E('thead',{},[E('tr',{},['Band / role','PCI','RSRP','RSRQ','SINR'].map(function(label){return E('th',{scope:'col'},[_(label)]);} ))]),carrierList
                    ])]),matrixNote,
                    E('div',{class:'s4-muted s4-note'},[_('Secondary carrier activation unconfirmed. Signal values in dBm / dB.')])
                ])
            ])
        ]);
        var css = E('style',{},[`
            .sy108-v4 { container-type:inline-size; --s4-line: rgba(128,128,128,.25); --s4-accent: #159a87; }
            .sy108-v4 .s4-title { font-size:1.35rem; font-weight:600; margin:0 0 10px; }
            .sy108-v4 .s4-tabs { display:flex; flex-wrap:wrap; gap:4px; border-bottom:1px solid var(--s4-line); margin-bottom:16px; }
            .sy108-v4 .s4-tab { font:inherit; font-size:.9rem; color:inherit; background:transparent; border:0; border-radius:0; box-shadow:none; padding:10px 14px; cursor:pointer; white-space:nowrap; border-bottom:2px solid transparent; }
            .sy108-v4 .s4-tab[aria-selected=true] { border-bottom-color:var(--s4-accent); font-weight:600; background:rgba(21,154,135,.08); }
            .sy108-v4 button:focus-visible { outline:2px solid var(--s4-accent); outline-offset:2px; }
            .sy108-v4 .s4-dashboard { font-size:14px; line-height:1.45; }
            .sy108-v4 .s4-top { display:flex; justify-content:space-between; align-items:center; gap:12px; padding:4px 0 16px; border-bottom:1px solid var(--s4-line); margin-bottom:18px; }
            .sy108-v4 .s4-eyebrow { font-size:10px; font-weight:600; letter-spacing:1.4px; opacity:.68; }
            .sy108-v4 .s4-operator { font-size:24px; font-weight:600; display:block; margin:3px 0; letter-spacing:-.5px; }
            .sy108-v4 .s4-muted { opacity:.72; font-size:12px; font-weight:400; }
            .sy108-v4 .s4-topright { text-align:right; flex-shrink:0; }
            .sy108-v4 .s4-status { display:inline-flex; align-items:center; gap:6px; font-size:13px; font-weight:600; margin-bottom:5px; }
            .sy108-v4 .s4-status:before { content:''; width:7px; height:7px; border-radius:50%; background:#929292; }
            .sy108-v4 .s4-status[data-connected=true]:before { background:var(--s4-accent); }
            .sy108-v4 .s4-columns { display:grid; grid-template-columns:minmax(0, .9fr) minmax(0, 1.1fr); gap:16px; align-items:start; }
            .sy108-v4 .s4-panel { min-width:0; margin:0; padding:15px; border:1px solid var(--s4-line); border-radius:9px; background:rgba(128,128,128,.045); }
            .sy108-v4 .s4-panel-head { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; margin-bottom:16px; }
            .sy108-v4 .s4-panel-head h3 { font-size:15px; font-weight:600; margin:0; padding:0; border:0; }
            .sy108-v4 .s4-cell { font-size:11px; }
            .sy108-v4 .s4-signals { display:grid; gap:14px; }
            .sy108-v4 .s4-signal-head { display:flex; justify-content:space-between; align-items:baseline; gap:8px; margin-bottom:5px; }
            .sy108-v4 .s4-value { font-size:13px; font-weight:600; font-variant-numeric:tabular-nums; overflow-wrap:anywhere; }
            .sy108-v4 .s4-track { height:5px; border-radius:8px; background:rgba(128,128,128,.2); overflow:hidden; }
            .sy108-v4 .s4-fill { display:block; height:100%; width:0; border-radius:8px; }
            .sy108-v4 .s4-facts { display:grid; gap:8px; border-top:1px solid var(--s4-line); margin-top:17px; padding-top:12px; }
            .sy108-v4 .s4-fact { display:flex; align-items:baseline; justify-content:space-between; gap:10px; }
            .sy108-v4 .s4-fact .s4-value { text-align:right; }
            .sy108-v4 .s4-actions button { font-size:12px !important; padding:6px 9px !important; border:1px solid var(--s4-line) !important; background:rgba(128,128,128,.08) !important; border-radius:5px !important; }
            .sy108-v4 .s4-actions button:disabled { opacity:.5; cursor:default !important; }
            .sy108-v4 .s4-table-wrap { overflow-x:auto; }
            .sy108-v4 .s4-table { display:table; border-collapse:collapse; width:100%; font-size:12px; font-variant-numeric:tabular-nums; }
            .sy108-v4 .s4-table th, .sy108-v4 .s4-table td { display:table-cell; text-align:right; padding:9px 5px; white-space:nowrap; border:0; border-bottom:1px solid var(--s4-line); }
            .sy108-v4 .s4-table th { font-size:11px; font-weight:500; opacity:.7; }
            .sy108-v4 .s4-table th:first-child,.sy108-v4 .s4-table td:first-child { text-align:left; padding-left:0; }
            .sy108-v4 .s4-table td:last-child,.sy108-v4 .s4-table th:last-child { padding-right:0; }
            .sy108-v4 .s4-band { font-size:14px; font-weight:600; }
            .sy108-v4 .s4-role { display:block; font-size:10px; opacity:.7; }
            .sy108-v4 .s4-note { margin-top:10px; font-size:11px; overflow-wrap:anywhere; }
            @container (max-width:720px) { .sy108-v4 .s4-columns { grid-template-columns:1fr; gap:12px; } }
            @media (max-width:480px) { .sy108-v4 .s4-tab { padding:8px; font-size:12px; } .sy108-v4 .s4-panel { padding:11px; } .sy108-v4 .s4-operator { font-size:20px; } }
        `]);
        function updateNetwork(d) {
            var x = c(d), sim = x.physical_sim || {};
            set('operator',operatorName(d));
            set('connection',states[x.state] || x.state);
            connection.setAttribute('data-connected',String(x.state === 'pdp_active'));
            set('sim', (sim.slot == null ? '' : 'SIM ' + (sim.slot+1) + ' · ') + display((x.sim || {}).state));
            set('configured', ({auto:_('5G / 4G auto (SA + NSA)'),sa:_('5G SA only'),nsa:_('5G NSA'),lte:_('4G LTE only'),all:_('5G / 4G / 3G / 2G auto')})[selectedMode(x)]);
            if (!x.mode) set('configured',null);
            network.update(d);
        }
        function updateCarrier(s) {
            set('rat',s.mode); set('nr',s.nrRegistration); set('category',s.category); set('ca',s.ca);
            var serving = s.rows.filter(function(r){return r.serving === true;});
            var main = serving.find(function(r){return r.rat === 'nr';}) || serving[0] || {};
            setSignal('rsrp',main.rsrp,' dBm',-120,-80);
            setSignal('rsrq',main.rsrq,' dB',-22,-8);
            setSignal('sinr',main.sinr,' dB',-10,25);
            set('cell',main.band ? main.band + ' · PCI ' + display(main.pci) + ' · ' + display(main.arfcn) : null);
            var reported = s.rows.filter(function(r){return r.role !== _('Neighbor');});
            var nodes = reported.map(function(r){
                return E('tr',{},[
                    E('td',{},[E('span',{class:'s4-band'},[display(r.band || (r.band_candidates || []).join(' / '))]),E('span',{class:'s4-role'},[r.role])]),
                    E('td',{},[display(r.pci)]), E('td',{},[display(r.rsrp)]), E('td',{},[display(r.rsrq)]), E('td',{},[display(r.sinr)])
                ]);
            });
            carrierList.replaceChildren.apply(carrierList,nodes.length ? nodes : [E('tr',{},[E('td',{colspan:'5'},[_('No fresh carrier data')])])]);
            matrixNote.textContent = s.measurementStatus;

        }
        var error = udx.watch(udx.getStatus, function(d) {
            current = d.cellular || {};
            updateNetwork(d);
        }, initial);
        updateNetwork(initial);
        return m.render().then(function(node) {
            var ca = sy108ca.render({onSummary:updateCarrier,refreshContainer:summaryActions});
            var sections = [dashboard,node,ca,network.node];
            var labels = [_('Overview'),_('Network controls'),_('Carrier aggregation'),_('Advanced details')];
            var tabs = [], panels = sections.map(function(section,i){
                return E('div',{id:'sy108-panel-'+i,role:'tabpanel','aria-labelledby':'sy108-tab-'+i},[section]);
            });
            var active = 0;
            function select(index,focus) {
                active=index;
                tabs.forEach(function(t,i){
                    var selected = i===index;
                    t.setAttribute('aria-selected',String(selected)); t.tabIndex=selected?0:-1;
                    panels[i].style.display=selected?'':'none';
                });
                if(focus) tabs[index].focus();
            }
            labels.forEach(function(label,i){
                var button = E('button',{id:'sy108-tab-'+i,type:'button',role:'tab','aria-controls':'sy108-panel-'+i,
                    class:'s4-tab'},[label]);
                button.addEventListener('click',function(){select(i,false);});
                button.addEventListener('keydown',function(e){
                    var next=e.key==='ArrowRight'?(active+1)%tabs.length:e.key==='ArrowLeft'?(active+tabs.length-1)%tabs.length:e.key==='Home'?0:e.key==='End'?tabs.length-1:null;
                    if(next!==null){e.preventDefault();select(next,true);}
                });
                tabs.push(button);
            });
            select(0,false);
            return E('div',{class:'sy108-v4'},[css,E('h2',{class:'s4-title'},[_('SY108 Dashboard')]),error,
                E('div',{role:'tablist','aria-label':_('SY108 dashboard sections'),class:'s4-tabs'},tabs),
                E('div',{},panels)]);
        });
    },
    handleSaveApply : null,
    handleSave : null,
    handleReset : null
});
