'use strict';
'require baseclass';
'require rpc';
'require poll';
'require ui';

var cellularStatus = rpc.declare({object:'udx.cellular',method:'status',expect:{'':{}},reject:true});
var get = rpc.declare({object:'sy108-ca',method:'status',expect:{'':{}},reject:true});
var configure = rpc.declare({object:'sy108-ca',method:'configure',params:['target','restore'],expect:{'':{}},reject:true});
var refresh = rpc.declare({object:'sy108-ca',method:'refresh',expect:{'':{}},reject:true});
var MATRIX_MAX_AGE = 120;
function ageOf(now, timestamp) {
    return Number.isFinite(now) && Number.isFinite(timestamp) && now >= timestamp ? now - timestamp : null;
}
function monitoring(live, sample, now, measurement) {
    var rows = [];
    measurement = measurement || {};
    if (live.cfun !== 1 || (live.sim || {}).state !== 'READY' || live.state === 'uncertain')
        return {mode: _('Unavailable'), rows: rows};
    var errors = live.cell_query_errors || {};
    var cells = (Array.isArray(live.cells) ? live.cells : []).filter(function(c) {
        var age = ageOf(now, c.sample_uptime);
        return age !== null && age <= (c.serving ? 45 : 150) &&
            (c.rat === 'lte' || c.rat === 'nr') &&
            !errors[c.rat + (c.serving ? '_serving' : '_neighbors')];
    });
    function serving(rat) {
        return cells.find(function(c) { return c.rat === rat && c.serving === true; });
    }
    function same(a, b) {
        return a && b && a.rat === b.rat && Number.isInteger(a.arfcn) &&
            Number.isInteger(a.pci) && a.arfcn === b.arfcn && a.pci === b.pci;
    }
    function add(cell, role, state) {
        if (cell) rows.push(Object.assign({}, cell, {role: role, state: state}));
    }
    var lte = serving('lte'), nr = serving('nr'), mode = _('Unknown');
    var lteReg = live.registration || {}, nrReg = live.nr_registration || {};
    var act = (live.operator || {}).act;
    if (nr && (act === 13 || lteReg.act === 13) && lte)
        mode = '5G NSA';
    else if (nr && act === 11 && lteReg.act !== 13)
        mode = '5G SA';
    else if (nr && nrReg.registered === true && nrReg.act === 11 && !lte && act !== 13)
        mode = '5G SA';
    else if (lte && !nr && !errors.nr_serving && (act === 7 || act === 10 || lteReg.act === 7 || lteReg.act === 10) &&
             act !== 11 && act !== 13 && lteReg.act !== 13 && nrReg.registered !== true)
        mode = 'LTE';
    else if (nr)
        mode = _('5G · SA/NSA unconfirmed');
    else if (lte && lteReg.registered === true && nrReg.registered !== true) {
        var observedAct = Number.isInteger(lteReg.act) ? lteReg.act : act;
        mode = _('LTE serving');
        if (Number.isInteger(observedAct))
            mode += ' (AcT ' + observedAct + ')';
    }

    if (mode !== '5G SA') {
        add(lte, 'PCC', _('Serving'));
        // Independently age the periodic and on-demand matrices. Only use a
        // matrix whose first column matches the currently observed LTE PCC.
        var matrices = [
            {carriers: sample.carriers, timestamp: sample.carrier_sample_uptime == null ? sample.sample_uptime : sample.carrier_sample_uptime},
            {carriers: measurement.status === 'ok' ? measurement.carriers : null, timestamp: measurement.sample_uptime}
        ].map(function(m) {
            return {age: ageOf(now, m.timestamp), timestamp: m.timestamp,
                cells: (Array.isArray(m.carriers) ? m.carriers : []).map(function(c) {
                    return Object.assign({}, c, {rat:'lte', arfcn:c.earfcn, sample_uptime:m.timestamp});
                })};
        }).filter(function(m) {
            return m.age !== null && m.age <= MATRIX_MAX_AGE && same(lte, m.cells[0]);
        }).sort(function(a,b) { return a.age - b.age; });
        if (matrices.length) {
            matrices[0].cells.slice(1).forEach(function(c) {
                if (rows.some(function(row) { return same(row, c); })) return;
                // Use a complete measurement record from the newest matching
                // matrix that has metrics; never borrow from a different PCI.
                var signal = matrices.map(function(m) {
                    return m.cells.slice(1).find(function(x) {
                        return same(x,c) && ['rsrp','rsrq','sinr'].some(function(k) { return Number.isFinite(x[k]); });
                    });
                }).find(Boolean);
                add(signal || c, _('SCC candidate'), _('Reported · activation unknown'));
            });
        }
    }
    add(nr, mode === '5G NSA' ? 'PSCell' : mode === '5G SA' ? 'PCell' : _('NR serving'), _('Serving'));
    cells.filter(function(c) { return c.serving === false; }).forEach(function(c) {
        if (!rows.some(function(row) { return same(row, c); }))
            add(c, _('Neighbor'), _('Detected'));
    });
    return {mode: mode, rows: rows};
}

function renderCarrierRows(table, rows, now) {
    function metric(value, unit) {
        return value == null ? null : value + unit;
    }
    table.replaceChildren.apply(table, rows.map(function(c) {
        var values = [c.role, c.state, c.band || (c.band_candidates || []).join(' / '),
            c.arfcn, c.pci, metric(c.bandwidth_mhz, ' MHz'), metric(c.rsrp, ' dBm'),
            metric(c.rsrq, ' dB'), metric(c.sinr, ' dB'),
            ageOf(now,c.sample_uptime) === null ? null : Math.floor(ageOf(now,c.sample_uptime)) + ' s'];
        return E('tr', {class: 'tr'}, values.map(function(value) {
            return E('td', {class: 'td'}, value == null || value === '' ? '—' : String(value));
        }));
    }));
}

return baseclass.extend({
    render: function(options) {
        options = options || {};
        var values = {}, initialized = false;
        var restore = E('input',{type:'checkbox',checked:true});
        var status = E('p',{'aria-live':'polite'},_('Waiting for CA helper'));
        var rows = ['LTE category','CA configuration','CA info (raw)','Reported LTE carriers','Sample age','Startup preference','Last result'];
        var table = E('table',{class:'table'},rows.map(function(k) {
            values[k] = E('td',{class:'td'},'—');
            return E('tr',{class:'tr'},[E('td',{class:'td'},_(k)),values[k]]);
        }));
        function show(k,v) { values[k].textContent = v == null ? '—' : String(v); }
        var enable, disable, read, quickRead;
        var mode = E('strong', {}, '—');
        var nrRegistration = E('strong', {}, '—');
        var measurementStatus = E('p', {'aria-live':'polite'}, _('No on-demand measurement yet'));
        var requestBusy = false, measurementPending = false, applying = false;
        function controls() {
            enable.disabled = disable.disabled = requestBusy || applying || measurementPending;
            read.disabled = requestBusy || applying || measurementPending;
            if (quickRead) quickRead.disabled = read.disabled;
        }
        var carrierRows = E('tbody');
        var carrierTable = E('table', {class: 'table'}, [
            E('thead', {}, E('tr', {class: 'tr'},
                ['Role', 'State', 'Band', 'EARFCN / NR-ARFCN', 'PCI', 'Bandwidth', 'RSRP', 'RSRQ', 'SINR', 'Sample age']
                    .map(function(label) { return E('th', {class:'th', scope:'col'}, _(label)); }))),
            carrierRows
        ]);
        function update() {
            return Promise.all([get(), cellularStatus().catch(function() { return {}; })]).then(function(result) {
                var s = result[0];
                var cfg=s.config||{}, a=s.sample||{}, age=a.sample_uptime==null||s.now_uptime==null?null:Math.floor(s.now_uptime-a.sample_uptime), fresh=age!=null&&age>=0&&age<=180;
                if (!initialized) { restore.checked=cfg.target==null?true:cfg.restore===true; initialized=true; }
                status.textContent=(s.phase||'unknown')+': '+(s.message||'');
                show('LTE category',fresh&&a.category!=null?'Cat '+a.category:null);
                show('CA configuration',fresh&&a.bitmap!=null?(a.enabled?'Enabled':'Disabled')+' (0x'+a.bitmap.toString(16)+')':null);
                show('CA info (raw)',fresh?a.ca_info:null);
                show('Reported LTE carriers',fresh&&Array.isArray(a.carriers)?a.carriers.map(function(c){return c.band+' / '+c.earfcn+' / PCI '+c.pci;}).join(' + '):null);
                show('Sample age',age==null?null:Math.max(0,age)+' s'+(fresh?'':' (stale)'));
                show('Startup preference',cfg.restore&&cfg.target!=null?(cfg.target?'Enable CA':'Disable CA'):'No automatic change');
                show('Last result',s.message+(Object.keys(a.errors||{}).length?' | Some queries failed':''));
                var m = s.lte_measurement || {}, mAge = ageOf(s.now_uptime, m.sample_uptime);
                var pendingAge = ageOf(s.now_uptime, m.requested_uptime);
                measurementPending = m.status === 'pending' && pendingAge !== null && pendingAge <= 120;
                applying = s.phase === 'applying';
                var snapshot = monitoring(result[1], fresh && !applying ? a : {}, s.now_uptime, applying ? {} : m);
                mode.textContent = snapshot.mode;
                var registered = (result[1].nr_registration || {}).registered;
                nrRegistration.textContent = registered === true ? _('Registered') : registered === false ? _('Not registered') : _('Unknown');
                if (measurementPending) measurementStatus.textContent = _('Collecting LTE signal measurements…');
                else if (m.status === 'pending') measurementStatus.textContent = _('Measurement timed out; retry manually');
                else if (m.status === 'ok' && mAge !== null) measurementStatus.textContent = _('On-demand LTE matrix: ') + Math.floor(mAge) + ' s' + (mAge > MATRIX_MAX_AGE ? ' (' + _('stale') + ')' : '');
                else if (m.status === 'unavailable') measurementStatus.textContent = _('Measurement unavailable: ') + (m.reason || '');
                else measurementStatus.textContent = _('No on-demand measurement yet');
                renderCarrierRows(carrierRows, snapshot.rows, s.now_uptime);
                if (options.onSummary) options.onSummary({mode:snapshot.mode, nrRegistration:nrRegistration.textContent,
                    category:fresh && a.category!=null ? 'Cat '+a.category : null,
                    ca:fresh && a.bitmap!=null ? (a.enabled?_('Enabled'):_('Disabled')) : null,
                    rows:snapshot.rows, measurementStatus:measurementStatus.textContent});
                controls();
            }).catch(function(e){status.textContent=_('CA helper unavailable: ')+e.message; rows.forEach(function(k){show(k,null);}); mode.textContent=_('Unavailable'); nrRegistration.textContent=_('Unknown'); measurementStatus.textContent=_('Measurement status unavailable'); renderCarrierRows(carrierRows, []); applying=true; controls(); if(options.onSummary) options.onSummary({mode:_('Unavailable'),nrRegistration:_('Unknown'),rows:[],measurementStatus:measurementStatus.textContent});});
        }
        function action(label,fn) {
            var b=E('button',{type:'button',style:'font:inherit;color:inherit;background:transparent;border:1px solid currentColor;border-radius:6px;padding:8px 12px;cursor:pointer;white-space:normal',click:function(){
                requestBusy=true; controls();
                return fn().then(function(r){if(!r.accepted)throw new Error(r.error||'Request rejected');status.textContent=_('Request queued; check result below.'); return update();}).catch(function(e){ui.addNotification(null,E('p',{},e.message),'error');}).finally(function(){requestBusy=false; controls();});
            }},[label]); b.textContent=label; return b;
        }
        enable=action(_('Enable Cat 12 / CA'),function(){return configure(true,restore.checked);});
        disable=action(_('Disable CA (rollback)'),function(){return configure(false,restore.checked);});
        read=action(_('Refresh CA and carrier measurements'),refresh);
        if (options.refreshContainer) {
            quickRead=action(_('Refresh carrier measurements'),refresh);
            options.refreshContainer.appendChild(quickRead);
        }
        poll.add(update,5); update();
        return E('section',{class:'cbi-section'},[
            E('h3',{},_('LTE carrier aggregation')),
            E('p',{},_('SY108 configuration position 11. Applying a changed setting briefly restarts the radio. Use local USB access.')),
            E('label',{},[restore,' ',_('Restore selected setting on startup')]),
            E('div',{style:'display:flex;flex-wrap:wrap;gap:8px;margin:10px 0'},[enable,disable,read]),status,table,
            E('h4', {}, _('Carrier monitoring')),
            E('p', {}, [_('Actual radio access (observed)'), ' · ', mode]),
            E('p', {}, [_('5G registration'), ' · ', nrRegistration]),
            E('p', {}, _('Configured network mode is a preference, not proof of 5G connectivity.')),
            measurementStatus,
            E('div', {style:'overflow-x:auto'}, carrierTable),
            E('p', {}, _('SCC activation, modulation, MIMO and uplink CA are unavailable from the current telemetry.'))
        ]);
    }
});
