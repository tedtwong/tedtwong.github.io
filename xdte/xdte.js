function renderDistributionComparison(data) {
  const controls=document.querySelector("#distribution-expiration-controls");
  const chart=document.querySelector("#distribution-comparison-chart");
  const note=document.querySelector("#distribution-comparison-note");
  const sigmaLevels=document.querySelector("#distribution-sigma-levels");
  const shadowValidation=document.querySelector("#physical-shape-shadow-validation");
  const slider=document.querySelector("#distribution-scan-slider");
  const scanOutput=document.querySelector("#distribution-scan-output");
  const scans=(data?.scans?.length?data.scans:[{
    snapshot_id:"latest",observed_at_et:data?.observed_at_et,
    expirations:data?.expirations || [],
  }]).filter(scan=>(scan.expirations||[]).length);
  if(!scans.length){
    controls.replaceChildren();slider.disabled=true;scanOutput.textContent="Unavailable";
    const empty='<p class="chart-empty">No matching physical-forecast and risk-neutral curves are available.</p>';
    chart.innerHTML=empty;note.textContent="";sigmaLevels.replaceChildren();shadowValidation?.replaceChildren();return;
  }
  const sessionChanged=slider.dataset.sessionDate!==(data?.session_date||"");
  const priorMaximum=Number(slider.max);
  const priorValue=Number(slider.value);
  const wasFollowingLatest=slider.dataset.followLatest!=="false" && (!Number.isFinite(priorValue)||priorValue>=priorMaximum);
  let selectedScanIndex=sessionChanged||wasFollowingLatest?scans.length-1:Math.max(0,Math.min(scans.length-1,priorValue));
  slider.min="0";slider.max=String(scans.length-1);slider.step="1";slider.value=String(selectedScanIndex);slider.disabled=scans.length===1;
  slider.dataset.sessionDate=data?.session_date||"";
  slider.dataset.followLatest=String(selectedScanIndex===scans.length-1);
  const timeLabel=value=>value?new Intl.DateTimeFormat("en-US",{hour:"numeric",minute:"2-digit",timeZone:"America/New_York"}).format(new Date(value))+" ET":"Unknown time";
  const allExpirations=[...new Set(scans.flatMap(scan=>(scan.expirations||[]).map(row=>row.expiration)).filter(Boolean))].sort();
  let rows=[];
  const previousExpiration=controls.dataset.selectedExpiration;
  const initialRows=scans[selectedScanIndex]?.expirations||[];
  let selectedExpiration=allExpirations.includes(previousExpiration)
    ? previousExpiration : (initialRows[0]?.expiration||allExpirations[0]||"");
  controls.dataset.selectedExpiration=selectedExpiration;
  const setActiveButton=()=>controls.querySelectorAll("button").forEach(button=>{
    const active=button.dataset.distributionExpiration===selectedExpiration;
    const available=rows.some(row=>row.expiration===button.dataset.distributionExpiration);
    button.classList.toggle("is-active",active);
    button.classList.toggle("is-unavailable",!available);
    button.disabled=!available;
    button.setAttribute("aria-pressed",String(active));
    button.setAttribute("aria-disabled",String(!available));
    button.title=available?"":`Unavailable at ${timeLabel(scans[selectedScanIndex]?.observed_at_et)}`;
  });
  const setScan=()=>{
    const scan=scans[selectedScanIndex];
    rows=scan.expirations||[];
    scanOutput.textContent=`${timeLabel(scan.observed_at_et)} · scan ${selectedScanIndex+1} of ${scans.length}`;
    const buttons=allExpirations.map(expiration=>{
      const button=document.createElement("button");
      button.type="button";
      button.dataset.distributionExpiration=expiration;
      button.textContent=expiration.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
      button.onclick=()=>{selectedExpiration=expiration;controls.dataset.selectedExpiration=selectedExpiration;setActiveButton();draw();};
      return button;
    });
    controls.replaceChildren(...buttons);
    setActiveButton();
    draw();
  };
  function draw() {
    const scan=scans[selectedScanIndex];
    const row=rows.find(row=>row.expiration===selectedExpiration);
    if(!row){
      const formatted=selectedExpiration.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
      const scan=scans[selectedScanIndex];
      const message=`The ${formatted} distribution is unavailable for this scan. The requested expiration remains selected; move to another scan or choose a different expiration.`;
      const empty=`<p class="chart-empty">${message}</p>`;
      chart.innerHTML=empty;
      note.textContent=`As of ${scan.observed_at_et}. A missing fit is shown explicitly and is never replaced with the next available expiration.`;
      sigmaLevels.replaceChildren();shadowValidation?.replaceChildren();return;
    }
    const finiteNonnegative=value=>value!==null && value!=="" && Number.isFinite(Number(value)) && Number(value)>=0 ? Number(value) : null;
    const snapshotSpx=finiteNonnegative(row.spot);
    const marketReferences=scan.market_references||{};
    const openingSpx=finiteNonnegative(marketReferences.session_open_spx)??finiteNonnegative(data.session_open_spx)??snapshotSpx;
    if(!(snapshotSpx>0 && openingSpx>0)){
      const empty="SPX session-open or selected-scan reference is unavailable.";
      chart.textContent=empty;sigmaLevels.replaceChildren();shadowValidation?.replaceChildren();return;
    }
    const returnTicks=[-7.5,-5,-2.5,0,2.5,5,7.5];
    const xmin=openingSpx*.925,xmax=openingSpx*1.075,xTicks=returnTicks.map(value=>openingSpx*(1+value/100));
    const ymin=0,ymax=1,yTicks=[0,.25,.5,.75,1];
    const inView=points=>(points||[]).filter(p=>Number.isFinite(p.return_pct)&&Number.isFinite(p.density)).map(p=>({...p,spx_level:snapshotSpx*(1+p.return_pct/100)})).filter(p=>p.spx_level>=xmin&&p.spx_level<=xmax);
    const compactPoints=field=>(row[field]||[]).map((density,index)=>({return_pct:data.return_grid?.[index],density}));
    const reference=inView(row.reference||compactPoints("reference_density")),riskNeutral=inView(row.risk_neutral||compactPoints("risk_neutral_density"));
    const cdfRecalibrated=inView(row.cdf_recalibrated||compactPoints("cdf_recalibrated_density"));
    const empiricalResidual=inView(row.empirical_residual||compactPoints("empirical_residual_density"));
    const realizedResidual=inView(row.realized_residual||compactPoints("realized_residual_density"));
    const all=[...reference,...riskNeutral,...cdfRecalibrated,...empiricalResidual,...realizedResidual];
    const observedMax=Math.max(...all.map(p=>p.density));
    if(!(all.length>1 && observedMax>0)){
      const empty="No valid distribution values fall within the SPX-level range centered on the session open.";
      chart.textContent=empty;sigmaLevels.replaceChildren();shadowValidation?.replaceChildren();return;
    }
    const width=1050,height=420,left=70,right=25,top=25,bottom=65;
    const x=v=>left+(v-xmin)/(xmax-xmin)*(width-left-right);
    const y=v=>height-bottom-(v-ymin)/(ymax-ymin)*(height-top-bottom);
    const line=points=>points.map((p,i)=>`${i?'L':'M'}${x(p.spx_level).toFixed(2)},${y(p.density).toFixed(2)}`).join(' ');
    const levelLabel=value=>Number(value).toLocaleString('en-US',{minimumFractionDigits:0,maximumFractionDigits:0});
    const preciseLevel=value=>Number(value).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
    let axes='';
    for(const v of xTicks){axes+=`<line x1="${x(v)}" x2="${x(v)}" y1="${top}" y2="${height-bottom}" stroke="${Math.abs(v-openingSpx)<.01?'#aeb4bc':'#eceff2'}"/><text x="${x(v)}" y="${height-bottom+23}" text-anchor="middle">${levelLabel(v)}</text>`;}
    for(const v of yTicks){axes+=`<line x1="${left}" x2="${width-right}" y1="${y(v)}" y2="${y(v)}" stroke="#ddd"/><text x="${left-8}" y="${y(v)+4}" text-anchor="end">${v.toFixed(2)}</text>`;}
    const ivLabel=value=>finiteNonnegative(value)!==null ? `${(100*Number(value)).toFixed(2)}%` : 'unavailable';
    const timeYears=finiteNonnegative(row.time_to_expiration_years);
    const horizonValue=(specific,annualized)=>{
      const saved=finiteNonnegative(specific);
      if(saved!==null)return saved;
      const yearly=finiteNonnegative(annualized);
      return yearly!==null && timeYears!==null ? yearly*Math.sqrt(timeYears) : null;
    };
    const referenceHorizon=horizonValue(row.reference_horizon_volatility,row.reference_iv);
    const riskNeutralHorizon=horizonValue(row.risk_neutral_horizon_volatility,row.risk_neutral_iv);
    const vixFamilyHorizon=horizonValue(row.vix_family_risk_neutral_horizon_volatility,row.vix_clock_scale_iv);
    const sigmaPoints=value=>finiteNonnegative(value)===null||snapshotSpx===null?'unavailable':`${(snapshotSpx*Number(value)).toFixed(1)} SPX pts`;
    const horizonDays=finiteNonnegative(row.horizon_calendar_days) ?? (timeYears===null?null:timeYears*365.25);
    const horizonDuration=horizonDays===null?'exact horizon unavailable':horizonDays<1?`${(horizonDays*24).toFixed(2)} hours`:`${horizonDays.toFixed(3)} calendar days`;
    const referenceLabel=row.reference_label||"Physical forecast";
    const vixClockScale=finiteNonnegative(row.vix_clock_scale_iv);
    const physicalDiscount=finiteNonnegative(row.physical_discount);
    const bayesianShadowDiscount=finiteNonnegative(row.bayesian_shadow_discount);
    const fixedDiscount=row.physical_discount_source==='FIXED_DISCOUNT_WITH_BAYESIAN_SHADOW';
    const centeredDiscount=row.physical_discount_source==='DTE_CENTERED_BAYESIAN_TIME_PROFILE';
    const meanRevertingDiscount=['MEAN_REVERTING_200D_TIME_PROFILE','MEAN_REVERTING_200D_PRIOR_FALLBACK','MEAN_REVERTING_100D_EW_TIME_PROFILE','MEAN_REVERTING_100D_EW_PRIOR_FALLBACK'].includes(row.physical_discount_source);
    const discountCenter=finiteNonnegative(row.physical_discount_center);
    const longRunCenter=finiteNonnegative(row.physical_discount_long_run_center);
    const dailyRho=finiteNonnegative(row.physical_discount_rho_daily);
    const scaleText=vixClockScale===null?'VIX-family nonlinear-clock scale unavailable':`VIX-family nonlinear-clock scale: ${ivLabel(vixClockScale)}`;
    const discountText=physicalDiscount===null?'Physical discount unavailable':meanRevertingDiscount?`Mean-reverting discount d: ${physicalDiscount.toFixed(3)}${longRunCenter===null?'':` · long-run center: ${longRunCenter.toFixed(3)}`}${dailyRho===null?'':` · residual ρ: ${dailyRho.toFixed(3)}`}`:centeredDiscount?`Active time-profile discount d: ${physicalDiscount.toFixed(3)}${discountCenter===null?'':` · DTE center: ${discountCenter.toFixed(3)}`}${bayesianShadowDiscount===null?'':` · Bayesian shadow d: ${bayesianShadowDiscount.toFixed(3)}`}`:fixedDiscount?`Fixed physical discount d: ${physicalDiscount.toFixed(3)}${bayesianShadowDiscount===null?'':` · Bayesian shadow d: ${bayesianShadowDiscount.toFixed(3)}`}`:`Bayesian physical discount d: ${physicalDiscount.toFixed(3)}`;
    const horizonLegend=`<text x="${left+12}" y="${top+18}" fill="#168a91">${referenceLabel} horizon σ: ${ivLabel(referenceHorizon)} (${sigmaPoints(referenceHorizon)}) · ${referenceLabel} volatility: ${ivLabel(row.reference_iv)} (annualized equivalent)</text><text x="${left+12}" y="${top+40}" fill="#8b5cf6">SPXW-surface Q horizon σ: ${ivLabel(riskNeutralHorizon)} (${sigmaPoints(riskNeutralHorizon)}) · Option-implied risk-neutral volatility: ${ivLabel(row.risk_neutral_iv)} (annualized equivalent)</text><text x="${left+12}" y="${top+60}" fill="#555" font-size="12">VIX-family Q horizon σ: ${ivLabel(vixFamilyHorizon)} (${sigmaPoints(vixFamilyHorizon)}) · ${scaleText}</text><text x="${left+12}" y="${top+78}" fill="#555" font-size="12">${discountText} · Exact expiration horizon · ${horizonDuration}</text>`;
    const optionalPath=(points,color,dash,width=3.5,opacity=0.95)=>points.length>1?`<path d="${line(points)}" fill="none" stroke="${color}" stroke-width="${width}" stroke-opacity="${opacity}" stroke-dasharray="${dash}"/>`:'';
    const densityPaths=clipId=>`<g clip-path="url(#${clipId})"><path d="${line(reference)}" fill="none" stroke="#168a91" stroke-width="3" stroke-opacity="0.75"/><path d="${line(riskNeutral)}" fill="none" stroke="#8b5cf6" stroke-width="3" stroke-opacity="0.55"/>${optionalPath(cdfRecalibrated,"#F76915","8 4")}${optionalPath(empiricalResidual,"#2FA236","3 3")}${optionalPath(realizedResidual,"#667085","1 5",2)}</g>`;
    const shell=(clipId,legend,extraMarks,aria)=>`<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${aria}"><defs><clipPath id="${clipId}"><rect x="${left}" y="${top}" width="${width-left-right}" height="${height-top-bottom}"/></clipPath></defs>${axes}${legend}${densityPaths(clipId)}${extraMarks}<text x="${width/2}" y="${height-10}" text-anchor="middle">SPX level · centered on session open ${preciseLevel(openingSpx)}</text><text transform="translate(17 ${height/2}) rotate(-90)" text-anchor="middle">Density per 1% SPX move</text></svg>`;
    let sigmaMarks="";
    const sigmaRows=[];
    for(const [sigma,color,label] of [[referenceHorizon,"#168a91",referenceLabel],[riskNeutralHorizon,"#8b5cf6","Option-implied risk-neutral"]]){
      if(sigma===null || snapshotSpx===null || snapshotSpx<=0)continue;
      for(const multiple of [-2,-1,1,2]){
        const level=snapshotSpx*Math.exp(multiple*sigma);
        const returnPct=(level/snapshotSpx-1)*100;
        const boundary=`${multiple>0?'+':'−'}${Math.abs(multiple)}σ`;
        sigmaRows.push({label,boundary,multiple,level,returnPct,color});
        if(Math.abs(multiple)!==2)continue;
        if(level<xmin || level>xmax)continue;
        sigmaMarks+=`<line x1="${x(level)}" x2="${x(level)}" y1="${top+90}" y2="${height-bottom}" stroke="${color}" stroke-width="2" stroke-dasharray="2 5"><title>${label} ${boundary}: SPX ${level.toFixed(2)} (${returnPct>=0?'+':''}${returnPct.toFixed(3)}%)</title></line>`;
      }
    }
    let marketMarks=`<line x1="${x(openingSpx)}" x2="${x(openingSpx)}" y1="${top+90}" y2="${height-bottom}" stroke="#111827" stroke-width="3"><title>Session open: SPX ${openingSpx.toFixed(2)}</title></line>`;
    const marketRows=[
      [marketReferences.current_or_close_label||"Latest at selected scan",finiteNonnegative(marketReferences.current_or_close_spx),"#333ED4"],
      ["Prior-session close",finiteNonnegative(marketReferences.previous_session_close_spx),"#667085"],
    ].filter(item=>item[1]!==null);
    for(const [label,level,color] of marketRows){if(level>=xmin&&level<=xmax)marketMarks+=`<line x1="${x(level)}" x2="${x(level)}" y1="${top+90}" y2="${height-bottom}" stroke="${color}" stroke-width="2" stroke-dasharray="2 4"><title>${label}: SPX ${level.toFixed(2)}</title></line>`;}
    const shadowMeta=row.physical_shape_shadows||{};
    const validation=shadowMeta.rolling_origin_validation?.models||{};
    const validationRows=[
      ["Active physical",validation.active_physical],
      ["#2 PIT-calibrated shadow",validation.cdf_recalibrated_shadow],
      ["#3 empirical-residual shadow",validation.empirical_residual_shadow],
      ["Option-implied risk-neutral",validation.risk_neutral],
    ].filter(([,metrics])=>metrics?.observations);
    if(shadowValidation){
      shadowValidation.innerHTML=validationRows.length?`<h4>Rolling-origin calibration against realized settlements</h4><table><thead><tr><th>Model</th><th>Sessions</th><th>Mean PIT</th><th>PIT KS</th><th>Central 80%</th><th>Central 90%</th></tr></thead><tbody>${validationRows.map(([label,metrics])=>`<tr><th scope="row">${label}</th><td>${metrics.session_count}</td><td>${Number(metrics.mean_pit).toFixed(3)}</td><td>${Number(metrics.pit_ks_distance).toFixed(3)}</td><td>${(100*Number(metrics.central_80_coverage)).toFixed(1)}%</td><td>${(100*Number(metrics.central_90_coverage)).toFixed(1)}%</td></tr>`).join('')}</tbody></table><p class="chart-note">Strict session rolling-origin evidence only. Lower PIT KS is better; coverage should approach its stated level. These preliminary diagnostics have no trading authority.</p>`:'<p class="chart-empty">Rolling-origin physical-shape validation is not yet available.</p>';
    }
    const shadowLegend=`<div class="chart-legend"><span class="legend-key" style="--key:#168a91">Active physical</span><span class="legend-key" style="--key:#8b5cf6">Risk-neutral</span>${cdfRecalibrated.length?'<span class="legend-key legend-key--dashed" style="--key:#F76915">#2 PIT-calibrated shadow</span>':''}${empiricalResidual.length?'<span class="legend-key legend-key--estimated" style="--key:#2FA236">#3 empirical-residual shadow</span>':''}${realizedResidual.length?'<span class="legend-key legend-key--estimated" style="--key:#667085">Historical realized residual shape</span>':''}</div>`;
    const referenceLegend=shadowLegend+`<div class="chart-legend"><span class="legend-key" style="--key:#111827">Open ${preciseLevel(openingSpx)}</span>${marketRows.map(([label,level,color])=>`<span class="legend-key" style="--key:${color}">${label} ${preciseLevel(level)}</span>`).join('')}</div>`;
    const referenceMarks=sigmaMarks+marketMarks;
    chart.innerHTML=shell("distribution-density-horizon-clip",horizonLegend,referenceMarks,"Shape-scale-clock physical forecast versus option-implied risk-neutral terminal SPX-level density with exact expiration-horizon volatility and session reference levels")+referenceLegend;
    if(sigmaRows.length && snapshotSpx!==null){
      const levelCell=(label,boundary)=>{
        const item=sigmaRows.find(value=>value.label===label&&value.boundary===boundary);
        return item?`${item.level.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})} (${item.returnPct>=0?'+':''}${item.returnPct.toFixed(2)}%)`:'—';
      };
      const tableRows=[referenceLabel,'Option-implied risk-neutral'].map(label=>`<tr><th scope="row">${label}</th><td>${levelCell(label,'−2σ')}</td><td>${levelCell(label,'−1σ')}</td><td>${snapshotSpx.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}</td><td>${levelCell(label,'+1σ')}</td><td>${levelCell(label,'+2σ')}</td></tr>`).join('');
      sigmaLevels.innerHTML=`<h4>Sigma reference levels at the selected scan</h4><table><thead><tr><th>Distribution</th><th>−2σ</th><th>−1σ</th><th>Selected scan SPX</th><th>+1σ</th><th>+2σ</th></tr></thead><tbody>${tableRows}</tbody></table>`;
    }else sigmaLevels.innerHTML='<p class="chart-empty">Sigma SPX reference levels are unavailable for this scan.</p>';
    const age=Math.max(0,(Date.now()-Date.parse(scan.observed_at_et))/1000);
    const isLatest=selectedScanIndex===scans.length-1;
    const stateLabel=!isLatest?"HISTORICAL SCAN — ":data.status==="RETAINED_SESSION"?"RETAINED SESSION CLOSE — ":age>180?"STALE — ":"";
    const clippingNote=observedMax>ymax?' Density above 1.00 is clipped in the chart only; stored values are unchanged.':'';
    const retention=data.status==="RETAINED_SESSION"&&isLatest?" The completed session remains displayed until the next session records a valid distribution.":"";
    const discountDescription=meanRevertingDiscount?'The active discount combines a data-driven long-run center, a persistent residual state, a contemporaneous VIX-regime effect when supported by the saved model version, and the Bayesian relative intraday profile.':centeredDiscount?'The active discount preserves the Bayesian intraday profile but normalizes every DTE row to a 0.80 average; cross-DTE posterior levels remain observational.':fixedDiscount?'The fixed 0.80 discount converts that scale to physical variance; the Bayesian DTE/time posterior remains observational.':'The displayed Bayesian discount converts that scale to physical variance.';
    const modelDescription=String(row.reference_model_version||'').startsWith('spxw_shape_vix_nonlinear_clock_physical_v')?`SPXW supplies standardized shape/skew and forward; VIX1D/VIX9D/VIX supply total-variance scale through the nonlinear intraday/overnight/event clock; ${discountDescription}`:'This retained snapshot predates the active shape–scale–clock model.';
    const shadowDescription=cdfRecalibrated.length?` Shadow evidence: ${shadowMeta.session_count??'—'} independent sessions (${Number(shadowMeta.effective_session_count||0).toFixed(1)} recency-weighted); empirical blend weight ${Number(shadowMeta.empirical_blend_weight||0).toFixed(3)}; decision authority NONE.`:' Physical-shape shadow calibration is not yet available.';
    note.textContent=`${stateLabel}As of ${scan.observed_at_et} · ${Math.round(age/60)} minutes old · Option-implied fit: ${row.quality}. Teal: ${referenceLabel}. Purple: option-implied risk-neutral density. Orange dashed: monotone PIT/CDF recalibration (#2). Green dotted: empirical standardized-residual shadow (#3). Gray dotted: the historical realized residual shape mapped to the current horizon. ${modelDescription}${shadowDescription} Annualized-equivalent volatility and exact-horizon σ are both displayed over the remaining ${horizonDuration}. The horizontal scale is fixed at ${preciseLevel(xmin)} to ${preciseLevel(xmax)}, centered on the session open ${preciseLevel(openingSpx)}, and labeled in actual SPX levels. The solid dark line is the open; dotted reference lines mark the point-in-time latest/close and prior-session close. Dashed vertical lines mark exact-horizon ±2σ; ±1σ is reported in the reference table without additional chart lines. The vertical scale remains 0.00 to 1.00 density per 1% SPX move for comparability.${clippingNote} Stored tails and probability calculations are not truncated or renormalized. Risk-neutral probabilities are pricing measures, not real-world forecasts. Missing expirations are not replaced across scans.${retention}`;
  }
  slider.oninput=()=>{selectedScanIndex=Math.max(0,Math.min(scans.length-1,Number(slider.value)||0));slider.dataset.followLatest=String(selectedScanIndex===scans.length-1);setScan();};
  setScan();
}

function settlementScenarioChart(target, scenario, fixedScale = {}) {
  const node = document.querySelector(target);
  if (!node) return;
  const rows = (scenario?.rows || []).filter(r => [r.spx_level, r.all_open_net_pnl, r.expiring_today_net_pnl].every(v => typeof v === "number" && Number.isFinite(v)));
  if (!rows.length) { node.textContent = `Settlement scenarios for ${scenario?.session_date || "the selected session"} unavailable: ${scenario?.status || "no snapshot"}.`; return; }
  const retainedClose = scenario.display_mode === "RETAINED_SESSION_CLOSE" && !scenario.forward_session;
  const expiryLabel = retainedClose ? "Expiration-settled positions" : (scenario.forward_session ? `Expiring on ${scenario.session_date}` : "Expiring today only");
  const allLabel = retainedClose ? "Session-ending book · settlement payoff" : (scenario.forward_session ? "Outstanding at target · hypothetical settlement" : "All open · hypothetical settlement");
  const meicLabel = retainedClose ? "MEIC target-date component" : (scenario.forward_session ? `MEIC expiring on ${scenario.session_date}` : "MEIC expiring today");
  const width=1000,height=390,p={l:95,r:30,t:30,b:65};
  const finiteValue=value=>value!==null && value!==undefined && value!=="" && Number.isFinite(Number(value));
  const openingSpx=finiteValue(fixedScale.openingSpx)?Number(fixedScale.openingSpx):(finiteValue(scenario.grid_center_spx)?Number(scenario.grid_center_spx):Number(scenario.spot));
  const suppliedDomain=Array.isArray(fixedScale.xDomain)&&fixedScale.xDomain.length===2&&fixedScale.xDomain.every(finiteValue)&&Number(fixedScale.xDomain[1])>Number(fixedScale.xDomain[0]);
  const low=suppliedDomain?Number(fixedScale.xDomain[0]):rows[0].spx_level,high=suppliedDomain?Number(fixedScale.xDomain[1]):rows[rows.length-1].spx_level;
  const hasRealizedPoint = retainedClose && finiteValue(scenario.realized_expiry_net_pnl) && finiteValue(scenario.realized_settlement_spx);
  const hasMeicCurve = Number(scenario.meic_expiring_today_count || 0) > 0 && rows.every(row=>finiteValue(row.meic_expiring_today_net_pnl));
  const hasMeicRealizedPoint = retainedClose && finiteValue(scenario.meic_realized_expiry_net_pnl) && finiteValue(scenario.meic_realized_settlement_spx);
  const calculatedExtent=Math.max(1,...rows.flatMap(r=>[Math.abs(r.all_open_net_pnl),Math.abs(r.expiring_today_net_pnl),...(hasMeicCurve?[Math.abs(Number(r.meic_expiring_today_net_pnl))]:[])]),...(hasRealizedPoint?[Math.abs(Number(scenario.realized_expiry_net_pnl))]:[]),...(hasMeicRealizedPoint?[Math.abs(Number(scenario.meic_realized_expiry_net_pnl))]:[]))*1.08;
  const extent=finiteValue(fixedScale.yExtent)&&Number(fixedScale.yExtent)>0?Number(fixedScale.yExtent):calculatedExtent;
  const ymin=-extent,ymax=extent;
  const x=v=>p.l+(v-low)/(high-low||1)*(width-p.l-p.r),y=v=>p.t+(ymax-v)/(ymax-ymin)*(height-p.t-p.b);
  let marks="";
  for(let i=0;i<=6;i++){const v=ymin+(ymax-ymin)*i/6;marks+=`<line x1="${p.l}" x2="${width-p.r}" y1="${y(v)}" y2="${y(v)}" stroke="#e4e7ec"/><text x="${p.l-10}" y="${y(v)+4}" text-anchor="end" font-size="12">${money.format(v)}</text>`;}
  const xTicks=Number.isFinite(openingSpx)&&suppliedDomain?Array.from({length:7},(_,index)=>openingSpx*(.97+index*.01)):Array.from({length:7},(_,index)=>low+(high-low)*index/6);
  xTicks.forEach(value=>{marks+=`<line x1="${x(value)}" x2="${x(value)}" y1="${p.t}" y2="${height-p.b}" stroke="${Math.abs(value-openingSpx)<.01?'#aeb4bc':'#f0f2f5'}"/><text x="${x(value)}" y="${height-p.b+24}" text-anchor="middle" font-size="12">${number.format(value)}</text>`;});
  marks+=`<line x1="${p.l}" x2="${width-p.r}" y1="${y(0)}" y2="${y(0)}" stroke="#475467" stroke-width="1.5"/>`;
  const specs=[["all_open_net_pnl",allLabel, "#333ED4", ""],["expiring_today_net_pnl",expiryLabel, "#F76915", "7 4"]];
  if(hasMeicCurve)specs.push(["meic_expiring_today_net_pnl",meicLabel,"#7F56D9","3 3"]);
  for(const [field,label,color,dash] of specs){
    const line=rows.map((r,i)=>`${i?'L':'M'}${x(r.spx_level)},${y(r[field])}`).join(' ');
    marks+=`<g clip-path="url(#settlement-payoff-clip)"><path d="${line} L${x(high)},${y(0)} L${x(low)},${y(0)} Z" fill="${color}" fill-opacity=".10"/><path d="${line}" fill="none" stroke="${color}" stroke-width="3" stroke-opacity=".65" stroke-dasharray="${dash}"/></g>`;
    rows.filter(r=>r.spx_level>=low&&r.spx_level<=high).forEach(r=>{marks+=`<circle cx="${x(r.spx_level)}" cy="${y(r[field])}" r="4" fill="${color}" fill-opacity=".18"><title>SPX ${number.format(r.spx_level)} · ${label}: ${money.format(r[field])}</title></circle>`;});
  }
  const referenceSpx=hasRealizedPoint?Number(scenario.realized_settlement_spx):scenario.spot;
  if(Number.isFinite(openingSpx))marks+=`<line x1="${x(openingSpx)}" x2="${x(openingSpx)}" y1="${p.t}" y2="${height-p.b}" stroke="#111827" stroke-width="2.5"/><text x="${x(openingSpx)}" y="${height-p.b+43}" text-anchor="middle" font-size="12">Open ${number.format(openingSpx)}</text>`;
  if(typeof referenceSpx === "number")marks+=`<line x1="${x(referenceSpx)}" x2="${x(referenceSpx)}" y1="${p.t}" y2="${height-p.b}" stroke="#667085" stroke-dasharray="4 4"/><text x="${x(referenceSpx)}" y="${p.t-10}" text-anchor="middle" font-size="12">${retainedClose?"Settlement":"Current"} SPX ${number.format(referenceSpx)}</text>`;
  if(hasRealizedPoint)marks+=`<circle cx="${x(Number(scenario.realized_settlement_spx))}" cy="${y(Number(scenario.realized_expiry_net_pnl))}" r="7" fill="#2FA236" stroke="white" stroke-width="2"><title>Aggregate realized net P&amp;L at settlement: ${money.format(Number(scenario.realized_expiry_net_pnl))}</title></circle>`;
  if(hasMeicRealizedPoint)marks+=`<rect x="${x(Number(scenario.meic_realized_settlement_spx))-6}" y="${y(Number(scenario.meic_realized_expiry_net_pnl))-6}" width="12" height="12" transform="rotate(45 ${x(Number(scenario.meic_realized_settlement_spx))} ${y(Number(scenario.meic_realized_expiry_net_pnl))})" fill="#7F56D9" stroke="white" stroke-width="2"><title>MEIC realized net P&amp;L at settlement: ${money.format(Number(scenario.meic_realized_expiry_net_pnl))}</title></rect>`;
  node.innerHTML=`<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Net settlement payoff versus hypothetical SPX: outstanding positions and positions expiring on the selected session"><defs><clipPath id="settlement-payoff-clip"><rect x="${p.l}" y="${p.t}" width="${width-p.l-p.r}" height="${height-p.t-p.b}"/></clipPath></defs><text x="${(p.l+width-p.r)/2}" y="${height-8}" text-anchor="middle" font-size="13">Hypothetical SPX settlement level · fixed around session open</text>${marks}</svg><div class="chart-legend"><span class="legend-key" style="--key:#333ED4">${allLabel} (${scenario.all_open_count})</span><span class="legend-key" style="--key:#F76915">${expiryLabel} (${scenario.expiring_today_count})</span>${hasMeicCurve?`<span class="legend-key" style="--key:#7F56D9">${meicLabel} (${scenario.meic_expiring_today_count})</span>`:""}</div>`;
  if(hasRealizedPoint)node.insertAdjacentHTML("beforeend",`<div class="chart-legend"><span class="legend-key" style="--key:#2FA236">Actual expiration-settled net P&amp;L ${money.format(Number(scenario.realized_expiry_net_pnl))}</span></div>`);
  if(hasMeicRealizedPoint)node.insertAdjacentHTML("beforeend",`<div class="chart-legend"><span class="legend-key" style="--key:#7F56D9">MEIC realized net P&amp;L ${money.format(Number(scenario.meic_realized_expiry_net_pnl))} · component of aggregate</span></div>`);
  const note=document.createElement("p");note.className="chart-note";note.textContent=`${scenario.note} Session ${scenario.session_date}. ${Number.isFinite(openingSpx)?`Horizontal scale ${number.format(low)}–${number.format(high)}, centered on session-open SPX ${number.format(openingSpx)}. `:""}${scenario.as_of_et ? `SPX as of ${scenario.as_of_et}. ` : ""}${scenario.excluded_count ? `Warning: ${scenario.excluded_count} open position(s) excluded; incomplete result. ` : ""}${scenario.expiring_today_count===0 ? `No open positions expire on ${scenario.session_date}; orange curve is zero.` : ""}`;node.appendChild(note);
}

function renderSettlementScenarioHorizons(horizons, afterMidnightHorizons = [], rollForwardAtEt = null, history = null) {
  const controls=document.querySelector("#settlement-horizon-controls");
  const slider=document.querySelector("#settlement-scan-slider");
  const scanOutput=document.querySelector("#settlement-scan-output");
  const rollForwardAt=Date.parse(rollForwardAtEt || "");
  const useAfterMidnight=Array.isArray(afterMidnightHorizons) && afterMidnightHorizons.length && Number.isFinite(rollForwardAt) && Date.now()>=rollForwardAt;
  const selectedHorizons=useAfterMidnight?afterMidnightHorizons:horizons;
  const currentScenarios=(Array.isArray(selectedHorizons)?selectedHorizons:[]).filter(Boolean);
  const activeSession=currentScenarios[0]?.reference_session_date || currentScenarios[0]?.session_date || "";
  const savedScans=history?.session_date===activeSession && Array.isArray(history?.scans)?history.scans:[];
  const scans=(savedScans.length?savedScans:[{observed_at_et:currentScenarios[0]?.as_of_et,horizons:currentScenarios}]).filter(scan=>(scan.horizons||[]).length);
  const finiteValue=value=>value!==null&&value!==undefined&&value!==""&&Number.isFinite(Number(value));
  const firstScenario=scans.flatMap(scan=>scan.horizons||[])[0]||{};
  const openingSpx=finiteValue(history?.session_open_spx)?Number(history.session_open_spx):(finiteValue(firstScenario.grid_center_spx)?Number(firstScenario.grid_center_spx):Number(firstScenario.spot));
  const xDomain=Number.isFinite(openingSpx)?[openingSpx*.97,openingSpx*1.03]:null;
  controls.dataset.rollForwardApplied=String(Boolean(useAfterMidnight));
  if(!scans.length){controls.replaceChildren();slider.disabled=true;scanOutput.textContent="Unavailable";settlementScenarioChart("#settlement-scenario-chart",{status:"NO_SETTLEMENT_HORIZONS",rows:[]});return;}
  const sessionChanged=slider.dataset.sessionDate!==activeSession;
  const priorMaximum=Number(slider.max),priorValue=Number(slider.value);
  const wasFollowingLatest=slider.dataset.followLatest!=="false"&&(!Number.isFinite(priorValue)||priorValue>=priorMaximum);
  let selectedScanIndex=sessionChanged||wasFollowingLatest?scans.length-1:Math.max(0,Math.min(scans.length-1,priorValue));
  slider.min="0";slider.max=String(scans.length-1);slider.step="1";slider.value=String(selectedScanIndex);slider.disabled=scans.length===1;
  slider.dataset.sessionDate=activeSession;slider.dataset.followLatest=String(selectedScanIndex===scans.length-1);
  const timeLabel=value=>value?new Intl.DateTimeFormat("en-US",{hour:"numeric",minute:"2-digit",timeZone:"America/New_York"}).format(new Date(value))+" ET":"Current";
  let scenarios=[];
  const offsetFor=(scenario,index)=>Number.isInteger(scenario?.horizon_trading_days)
    ? scenario.horizon_trading_days : index;
  let selected=0;
  const setActiveButton=()=>controls.querySelectorAll("button").forEach(button=>{
    const active=Number(button.dataset.settlementHorizon)===selected;
    button.classList.toggle("is-active",active);
    button.setAttribute("aria-pressed",String(active));
  });
  const extentFor=offset=>{
    const values=[1];
    for(const scan of scans){
      const horizons=scan.horizons||[];
      const scenario=horizons.find((item,index)=>offsetFor(item,index)===offset);
      if(!scenario)continue;
      for(const row of scenario.rows||[])for(const field of ["all_open_net_pnl","expiring_today_net_pnl","meic_expiring_today_net_pnl"])if(finiteValue(row[field]))values.push(Math.abs(Number(row[field])));
      if(finiteValue(scenario.realized_expiry_net_pnl))values.push(Math.abs(Number(scenario.realized_expiry_net_pnl)));
      if(finiteValue(scenario.meic_realized_expiry_net_pnl))values.push(Math.abs(Number(scenario.meic_realized_expiry_net_pnl)));
    }
    return Math.max(...values)*1.08;
  };
  const draw=()=>{
    const scenario=scenarios.find((item,index)=>offsetFor(item,index)===selected);
    settlementScenarioChart("#settlement-scenario-chart",scenario || {status:"NO_SETTLEMENT_HORIZONS",rows:[]},{openingSpx,xDomain,yExtent:extentFor(selected)});
  };
  const setScan=()=>{
    const scan=scans[selectedScanIndex];
    scenarios=(scan.horizons||[]).filter(Boolean);
    const previous=Number.parseInt(controls.dataset.selectedHorizon||"0",10);
    selected=scenarios.some((scenario,index)=>offsetFor(scenario,index)===previous)?previous:(scenarios.length?offsetFor(scenarios[0],0):0);
    const provenance=String(scan.capture_mode||"").startsWith("RECONSTRUCTED_")?" · reconstructed":"";
    scanOutput.textContent=`${timeLabel(scan.observed_at_et)}${provenance} · scan ${selectedScanIndex+1} of ${scans.length}`;
    const buttons=scenarios.map((scenario,index)=>{
      const offset=offsetFor(scenario,index);
      const button=document.createElement("button");
      button.type="button";
      button.dataset.settlementHorizon=String(offset);
      button.textContent=scenario.horizon_label || (offset===0 ? "Today" : `+${offset} day${offset===1?"":"s"}`);
      button.title=`Target session ${scenario.session_date || "unavailable"}`;
      button.onclick=()=>{selected=offset;controls.dataset.selectedHorizon=String(selected);setActiveButton();draw();};
      return button;
    });
    controls.dataset.selectedHorizon=String(selected);
    controls.replaceChildren(...buttons);
    setActiveButton();
    draw();
  };
  slider.oninput=()=>{selectedScanIndex=Math.max(0,Math.min(scans.length-1,Number(slider.value)||0));slider.dataset.followLatest=String(selectedScanIndex===scans.length-1);setScan();};
  setScan();
}

function deployedCapacityChart(rows) {
  const node = document.querySelector("#deployed-capacity-chart");
  if (!node) return;
  const controls = document.querySelector("#deployed-capacity-period-controls");
  const history = (Array.isArray(rows) ? rows : []).filter(row=>row?.date && Number.isFinite(Date.parse(`${row.date}T00:00:00Z`))).slice().sort((a,b)=>String(a.date).localeCompare(String(b.date)));
  if (!history.length) {node.textContent="No deployed-capacity history available.";return;}
  const sessionDateFormatter=new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",timeZone:"UTC"});
  const sessionDateLabel=value=>sessionDateFormatter.format(new Date(`${value}T00:00:00Z`));
  let selectedWindow = Number(controls?.dataset?.selectedWindow || 30);

  const draw = () => {
    const latestDay=Date.parse(`${history[history.length-1].date}T00:00:00Z`);
    const cutoff=latestDay-(Math.max(1,selectedWindow)-1)*24*60*60*1000;
    const displayed=history.filter(row=>Date.parse(`${row.date}T00:00:00Z`)>=cutoff);
    const width=1050,height=370,pad={l:90,r:105,t:46,b:72};
    const numeric=(value,fallback=0)=>Number.isFinite(Number(value))?Number(value):fallback;
    // Four fixed reserve slots keep the accounting sequence uninterrupted.
    // Daily P&L spans the full session as a background bar behind reserve data.
    const slotsPerSession=4;
    const maximumSlot=Math.max(1,displayed.length*slotsPerSession-1);
    const sessionX=(index,slot)=>pad.l+(index*slotsPerSession+slot)/maximumSlot*(width-pad.l-pad.r);
    const reserveTimeline=displayed.flatMap((row,index)=>{
      const opening=numeric(row.opening_deployed);
      return [
        {row,index,slot:0,phase:"Starting",value:opening,color:"#8da2fb"},
        {row,index,slot:3,phase:"Ending",value:numeric(row.deployed),color:"#333ed4"},
      ];
    });
    const changeBars=displayed.flatMap((row,index)=>{
      const opening=numeric(row.opening_deployed),reserved=numeric(row.reserved_today);
      const afterNew=numeric(row.after_new_deployment,opening+reserved);
      const afterExits=numeric(row.after_exits,afterNew-numeric(row.exited_today));
      return [
        {row,index,slot:1,label:"New filled",start:opening,end:afterNew,amount:reserved,color:"#f76915",anchor:"opening deployed"},
        {row,index,slot:2,label:"Exited / released",start:afterNew,end:afterExits,amount:afterExits-afterNew,color:"#2fa236",anchor:"post-fill deployed"},
      ];
    });
    const capacityValues=[0,...reserveTimeline.map(item=>item.value),...changeBars.flatMap(item=>[item.start,item.end])];
    let capacityMinimum=Math.min(...capacityValues),capacityMaximum=Math.max(...capacityValues);
    if(capacityMinimum===capacityMaximum)capacityMaximum=capacityMinimum+1;
    const capacityY=value=>pad.t+(capacityMaximum-numeric(value))/(capacityMaximum-capacityMinimum)*(height-pad.t-pad.b);
    const pnlRows=displayed.map((row,index)=>({row,index,value:Number(row.realized_pnl)}))
      .filter(item=>Number.isFinite(item.value));
    const pnlExtent=Math.max(1,...pnlRows.map(item=>Math.abs(item.value)));
    const pnlMinimum=-pnlExtent,pnlMaximum=pnlExtent;
    const pnlY=value=>pad.t+(pnlMaximum-value)/(pnlMaximum-pnlMinimum)*(height-pad.t-pad.b);
    const capacityTicks=Array.from({length:5},(_,i)=>capacityMinimum+(capacityMaximum-capacityMinimum)*i/4);
    let marks=capacityTicks.map(value=>`<line x1="${pad.l}" x2="${width-pad.r}" y1="${capacityY(value)}" y2="${capacityY(value)}" stroke="#ddd"/><text x="${pad.l-8}" y="${capacityY(value)+4}" text-anchor="end" font-size="12">${money.format(value)}</text>`).join("");
    if(pnlRows.length){
      const pnlTicks=Array.from({length:5},(_,i)=>pnlMinimum+(pnlMaximum-pnlMinimum)*i/4);
      marks+=pnlTicks.map(value=>`<text x="${width-pad.r+9}" y="${pnlY(value)+4}" text-anchor="start" fill="#6b7280" font-size="12">${money.format(value)}</text>`).join("");
      marks+=`<line x1="${pad.l}" x2="${width-pad.r}" y1="${pnlY(0)}" y2="${pnlY(0)}" stroke="#6b7280" stroke-opacity=".4" stroke-dasharray="4 4"/>`;
      pnlRows.forEach(item=>{const left=sessionX(item.index,0),right=sessionX(item.index,3),top=Math.min(pnlY(0),pnlY(item.value)),barHeight=Math.max(1,Math.abs(pnlY(0)-pnlY(item.value)));marks+=`<rect data-capacity-layer="pnl-overlay" data-capacity-date="${item.row.date}" data-capacity-left-x="${left}" data-capacity-right-x="${right}" x="${left}" y="${top}" width="${right-left}" height="${barHeight}" fill="#6b7280" opacity=".16"><title>${item.row.date}: daily realized P&L background bar ${money.format(item.value)}</title></rect>`;});
    }
    const labelEvery=Math.max(1,Math.ceil(displayed.length/12));
    changeBars.forEach(item=>{
      const top=Math.min(capacityY(item.start),capacityY(item.end));
      const barHeight=Math.max(1,Math.abs(capacityY(item.start)-capacityY(item.end)));
      const left=(sessionX(item.index,item.slot-1)+sessionX(item.index,item.slot))/2;
      const right=(sessionX(item.index,item.slot)+sessionX(item.index,item.slot+1))/2;
      marks+=`<rect data-capacity-layer="change" data-capacity-date="${item.row.date}" data-capacity-change="${item.label}" data-capacity-left-x="${left}" data-capacity-right-x="${right}" x="${left}" y="${top}" width="${right-left}" height="${barHeight}" fill="${item.color}" opacity=".78"><title>${item.row.date}: ${item.label} ${money.format(Math.abs(item.amount))}; starts at ${item.anchor} ${money.format(item.start)}; ends at ${money.format(item.end)}</title></rect>`;
    });
    // Session-to-session continuity is a dashed connector.  The solid line is
    // restarted within each day so its state order cannot cross day boundaries.
    for(let index=1;index<displayed.length;index++){
      const prior=reserveTimeline.find(item=>item.index===index-1&&item.phase==="Ending");
      const current=reserveTimeline.find(item=>item.index===index&&item.phase==="Starting");
      marks+=`<line data-capacity-layer="overnight-connector" x1="${sessionX(index-1,3)}" y1="${capacityY(prior.value)}" x2="${sessionX(index,0)}" y2="${capacityY(current.value)}" stroke="#333ed4" stroke-width="1.5" stroke-opacity=".48" stroke-dasharray="4 4"><title>${prior.row.date} close to ${current.row.date} open: ${money.format(prior.value)} → ${money.format(current.value)}</title></line>`;
    }
    displayed.forEach((row,index)=>{
      const points=reserveTimeline.filter(item=>item.index===index);
      marks+=`<path data-capacity-layer="session-line" data-capacity-date="${row.date}" d="${points.map((item,pointIndex)=>`${pointIndex?'L':'M'}${sessionX(item.index,item.slot)},${capacityY(item.value)}`).join(' ')}" fill="none" stroke="#333ed4" stroke-width="2.5"/>`;
    });
    reserveTimeline.forEach(item=>{marks+=`<circle data-capacity-layer="state" data-capacity-date="${item.row.date}" data-capacity-stage="${item.phase}" cx="${sessionX(item.index,item.slot)}" cy="${capacityY(item.value)}" r="4" fill="${item.color}" stroke="white" stroke-width="1"><title>${item.row.date} ${item.phase.toLowerCase()}: deployed reserve ${money.format(item.value)}</title></circle>`;});
    displayed.forEach((row,index)=>{
      if(index%labelEvery===0||index===displayed.length-1){const center=(sessionX(index,1)+sessionX(index,2))/2;marks+=`<text transform="translate(${center},${height-pad.b+20}) rotate(-30)" text-anchor="end" font-size="12">${sessionDateLabel(row.date)}</text>`;}
    });
    marks+=`<text x="${(pad.l+width-pad.r)/2}" y="18" text-anchor="middle" fill="#475467" font-size="12">Reserve accounting: Open + New − Exit = Close · reserve line connects Open to Close</text>`;
    marks+=`<text x="${(pad.l+width-pad.r)/2}" y="${height-10}" text-anchor="middle" font-size="12">Trading sessions only (ET; closed days omitted)</text><text transform="translate(18 ${(pad.t+height-pad.b)/2}) rotate(-90)" text-anchor="middle" font-size="12">Deployed reserve ($)</text><text transform="translate(${width-15} ${(pad.t+height-pad.b)/2}) rotate(90)" text-anchor="middle" fill="#6b7280" font-size="12">Daily realized P&amp;L ($; zero centered)</text>`;
    node.innerHTML=`<svg data-capacity-stage-order="open,new,exit,close" data-capacity-line-point-order="open,close" viewBox="0 0 ${width} ${height}" role="img" aria-label="The deployed-reserve line connects opening reserve directly to closing reserve; new-fill and exit changes remain as touching bars; daily realized P and L is a translucent full-session background bar">${marks}</svg><div class="chart-legend"><span class="legend-key" style="--key:#8da2fb">Opening reserve · line point</span><span class="legend-key" style="--key:#f76915">New filled reserve · change bar</span><span class="legend-key" style="--key:#2fa236">Exited / released reserve · change bar</span><span class="legend-key" style="--key:#333ed4">Closing reserve · line point</span><span class="legend-key" style="--key:#6b7280">Daily realized P&amp;L · background bar · right axis</span></div><p class="chart-note">The blue reserve line runs directly from Open to Close with no intermediate line points. The +New and −Exit change bars retain the intraday reconciliation and touch at their shared boundary. Each daily realized-P&amp;L value is a translucent gray background bar spanning that session from Open through Close on the independent right axis. It is drawn behind every capacity bar, line, and point. Dashed segments connect one session's close to the next session's open. The selected lookback is ${selectedWindow} calendar days; weekends and full-market holidays are omitted.</p>`;
    const reconciliationFailures=displayed.filter(row=>Math.abs(numeric(row.reconciliation_difference))>.01);
    if(reconciliationFailures.length)node.insertAdjacentHTML("beforeend",`<p class="chart-note">Warning: ${reconciliationFailures.length} displayed session(s) do not reconcile opening + deployment − exits to ending reserve.</p>`);
    if(displayed.some(row=>row.status!=="COMPLETE"))node.insertAdjacentHTML("beforeend","<p class=\"chart-note\">Warning: capacity or realized-P&amp;L history is incomplete.</p>");
  };

  if(controls){
    controls.querySelectorAll("button").forEach(button=>{
      const windowValue=Number(button.dataset.capacityWindow);
      const active=windowValue===selectedWindow;
      button.classList.toggle("is-active",active);
      button.setAttribute("aria-pressed",String(active));
      button.onclick=()=>{
        selectedWindow=windowValue;
        controls.dataset.selectedWindow=String(windowValue);
        controls.querySelectorAll("button").forEach(candidate=>{
          const isActive=Number(candidate.dataset.capacityWindow)===selectedWindow;
          candidate.classList.toggle("is-active",isActive);
          candidate.setAttribute("aria-pressed",String(isActive));
        });
        draw();
      };
    });
  }
  draw();
}

function reserveCapacityChart(flow) {
  const node = document.querySelector("#capacity-flow-chart");
  if (!node) return;
  const rows = flow?.rows || [];
  if (!rows.length) { node.textContent = "Capacity history unavailable."; return; }
  const width=900, height=260, left=85, right=25, top=32, bottom=60;
  const max=Math.max(1, ...rows.flatMap(r=>[r.start,r.end]));
  const min=Math.min(0, ...rows.flatMap(r=>[r.start,r.end]));
  const y=v=>top+(max-v)/(max-min)*(height-top-bottom);
  const step=(width-left-right)/rows.length;
  const colors={total:"#333ed4",reserved:"#f76915",released:"#2fa236"};
  let marks="";
  for(let i=0;i<=4;i++) { const v=min+(max-min)*i/4; marks+=`<line x1="${left}" x2="${width-right}" y1="${y(v)}" y2="${y(v)}" stroke="#ddd"/><text x="${left-8}" y="${y(v)+4}" text-anchor="end" font-size="12">${money.format(v)}</text>`; }
  rows.forEach((r,i)=>{ const x=left+i*step+step*.17, w=step*.66;
    marks+=`<rect x="${x}" y="${Math.min(y(r.start),y(r.end))}" width="${w}" height="${Math.max(1,Math.abs(y(r.start)-y(r.end)))}" fill="${colors[r.kind]}"><title>${r.label}: ${money.format(r.amount)}; available after step ${money.format(r.end)}</title></rect><text x="${x+w/2}" y="${Math.min(y(r.start),y(r.end))-9}" text-anchor="middle" font-size="12">${money.format(r.amount)}</text><text x="${x+w/2}" y="${height-bottom+22}" text-anchor="middle" font-size="12">${r.label}</text>`;
  });
  node.innerHTML=`<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Available aggregate reserve capacity: starting capacity, new reservations, exits and current availability">${marks}</svg>`;
  document.querySelector("#capacity-flow-note").textContent=`Aggregate limit ${money.format(flow.aggregate_limit)}; carried-in reserves ${money.format(flow.opening_reserved)}. New reservations consume capacity; exits and cancellations release it. The separate daily new-entry budget is not recycled.${flow.status !== "COMPLETE" ? " Warning: saved capacity history is incomplete." : ""}`;
}

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 2 });

const value = (v, formatter = number) => v === null || v === undefined || Number.isNaN(Number(v)) ? "—" : formatter.format(Number(v));
const signedPercentPoints = v => v === null || v === undefined || Number.isNaN(Number(v))
  ? "—"
  : `${Number(v) >= 0 ? "+" : ""}${number.format(Number(v))}%`;
const capacityClass = v => v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v)) && Number(v) <= 0 ? "negative" : "";
const pnlClass = v => Number(v) > 0 ? "positive" : Number(v) < 0 ? "negative" : "";
const slippageClass = v => Number(v) < 0 ? "positive" : Number(v) > 0 ? "negative" : "";
const positionZoneBadge = zone => {
  const values = {
    INSIDE_SHORTS: ["position-zone--green", "Inside", "Inside short strikes"],
    BETWEEN_SHORT_AND_LONG_PROFITABLE: ["position-zone--yellow", "Between +", "Between short and long strikes; position remains profitable"],
    BETWEEN_SHORT_AND_LONG: ["position-zone--orange", "Between", "Between short and long strikes"],
    OUTSIDE_LONGS: ["position-zone--red", "Outside", "Outside long strikes"],
  };
  const [className, label, title] = values[zone] || ["position-zone--unavailable", "N/A", "Unavailable"];
  return `<span class="position-zone ${className}" title="${title}">${label}</span>`;
};
const positionMap = (zone, row = {}) => {
  if (!zone || zone === "UNAVAILABLE") return '<span class="position-map--unavailable">—</span>';
  const strategy = String(row.strategy || "");
  const isPut = strategy === "BULL_PUT_CREDIT_SPREAD";
  const isCall = strategy === "BEAR_CALL_CREDIT_SPREAD";
  const direction = String(row.spx_position_direction || "CENTER");
  const markerColor = {
    INSIDE_SHORTS: "#2fa236",
    BETWEEN_SHORT_AND_LONG_PROFITABLE: "#eede04",
    BETWEEN_SHORT_AND_LONG: "#f76915",
    OUTSIDE_LONGS: "#fd0100",
  }[zone] || "#7a8491";
  const markerX = isPut
    ? ({ INSIDE_SHORTS: 72, BETWEEN_SHORT_AND_LONG_PROFITABLE: 32, BETWEEN_SHORT_AND_LONG: 32, OUTSIDE_LONGS: 8 }[zone] || 50)
    : isCall
      ? ({ INSIDE_SHORTS: 28, BETWEEN_SHORT_AND_LONG_PROFITABLE: 68, BETWEEN_SHORT_AND_LONG: 68, OUTSIDE_LONGS: 92 }[zone] || 50)
      : zone === "INSIDE_SHORTS"
        ? 50
        : zone === "OUTSIDE_LONGS"
          ? (direction === "LOWER" ? 8 : 92)
          : (direction === "LOWER" ? 24 : 76);
  let zones;
  let boundaries;
  const ticks = [4, 15.5, 27, 38.5, 50, 61.5, 73, 84.5, 96]
    .map(x => `<line x1="${x}" x2="${x}" y1="-5" y2="5" class="distance-tick"/>`)
    .join("");
  if (isPut) {
    zones = '<line x1="4" x2="20" class="risk-red"/><line x1="20" x2="42" class="risk-orange"/><line x1="42" x2="96" class="risk-green"/>';
    boundaries = '<line x1="20" x2="20" y1="-9" y2="9" class="long-boundary"/><text x="20" y="17" class="boundary-label">LP</text><line x1="42" x2="42" y1="-9" y2="9" class="short-boundary"/><text x="42" y="17" class="boundary-label">SP</text>';
  } else if (isCall) {
    zones = '<line x1="4" x2="58" class="risk-green"/><line x1="58" x2="80" class="risk-orange"/><line x1="80" x2="96" class="risk-red"/>';
    boundaries = '<line x1="58" x2="58" y1="-9" y2="9" class="short-boundary"/><text x="58" y="17" class="boundary-label">SC</text><line x1="80" x2="80" y1="-9" y2="9" class="long-boundary"/><text x="80" y="17" class="boundary-label">LC</text>';
  } else {
    zones = '<line x1="4" x2="14" class="risk-red"/><line x1="14" x2="34" class="risk-orange"/><line x1="34" x2="66" class="risk-green"/><line x1="66" x2="86" class="risk-orange"/><line x1="86" x2="96" class="risk-red"/>';
    boundaries = '<line x1="14" x2="14" y1="-9" y2="9" class="long-boundary"/><text x="14" y="17" class="boundary-label">LP</text><line x1="34" x2="34" y1="-9" y2="9" class="short-boundary"/><text x="34" y="17" class="boundary-label">SP</text><line x1="66" x2="66" y1="-9" y2="9" class="short-boundary"/><text x="66" y="17" class="boundary-label">SC</text><line x1="86" x2="86" y1="-9" y2="9" class="long-boundary"/><text x="86" y="17" class="boundary-label">LC</text>';
  }
  return `<svg class="position-map" viewBox="0 0 100 44" role="img" aria-label="Normalized SPX risk-zone map; ${positionZoneBadge(zone).replace(/<[^>]+>/g, "")}">
    <g transform="translate(0 15)"><line x1="4" x2="96" class="axis-baseline"/>${zones}${ticks}${boundaries}<circle cx="${markerX}" cy="0" r="3.5" fill="${markerColor}" stroke="#111827" stroke-width="1.5"/></g>
    <text x="4" y="41" class="axis-end-label">Lower SPX</text><text x="96" y="41" text-anchor="end" class="axis-end-label">Higher SPX</text>
  </svg>`;
};
const parsedPublicDate = value => {
  if (value === null || value === undefined || value === "") return null;
  let normalized = value;
  if (typeof value === "string") {
    const compact = value.trim().match(/^(\d{4})(\d{2})(\d{2})$/);
    normalized = compact
      ? `${compact[1]}-${compact[2]}-${compact[3]}T00:00:00Z`
      : /^\d{4}-\d{2}-\d{2}$/.test(value.trim())
        ? `${value.trim()}T00:00:00Z`
        : value;
  }
  const parsed = new Date(normalized);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
};
const shortTime = v => { const parsed = parsedPublicDate(v); return parsed ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }).format(parsed) : "—"; };
const shortDate = v => { const parsed = parsedPublicDate(v); return parsed ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(parsed) : "—"; };
const liveFeedUrl = "https://storage.googleapis.com/ibkr-steamroller-coins-xdte-feed/latest.json";
const historicalFeedBaseUrl = "https://storage.googleapis.com/ibkr-steamroller-coins-xdte-feed/history";
const autoRefreshIntervalMilliseconds = 5 * 60 * 1000;
const publicationRefreshDelayMilliseconds = 90 * 1000;
function publicationWindowDelay(now = Date.now()) {
  const offset = now % autoRefreshIntervalMilliseconds;
  return offset < publicationRefreshDelayMilliseconds ? publicationRefreshDelayMilliseconds - offset : 0;
}
function nextAutomaticRefreshDelay(now = Date.now()) {
  const boundary = Math.floor(now / autoRefreshIntervalMilliseconds) * autoRefreshIntervalMilliseconds;
  const target = boundary + publicationRefreshDelayMilliseconds;
  return (target > now ? target : target + autoRefreshIntervalMilliseconds) - now;
}
function scheduleAutomaticRefresh() {
  setTimeout(() => {
    scheduleAutomaticRefresh();
    if (!activeHistoricalDate && !document.hidden) refresh();
  }, nextAutomaticRefreshDelay());
}

let lastSuccessfulRefreshAt = 0;
let refreshInFlight = false;
let lastRenderedPublicationAt = 0;
let activeHistoricalDate = null;

function initializeTabbedNavigation() {
  const buttons = [...document.querySelectorAll('[role="tab"][data-tab]')];
  const panels = [...document.querySelectorAll("[data-tab-panel]")];
  const aliases = {
    "daily-heading": "today",
    "positions-heading": "positions",
    "funnel-history-heading": "opportunities",
    "distribution-comparison-heading": "forecasts",
    "estimated-market-variables-heading": "forecasts",
    "ledger-heading": "ledger",
    "trading-status-heading": "operations",
    "method-heading": "methodology",
  };
  const names = new Set(buttons.map(button => button.dataset.tab));
  const nameFromHash = () => {
    const raw = decodeURIComponent(location.hash.replace(/^#/, ""));
    return names.has(raw) ? raw : aliases[raw] || "today";
  };
  const activate = (name, { updateHash = true, focus = false, scroll = false } = {}) => {
    const selected = names.has(name) ? name : "today";
    buttons.forEach(button => {
      const active = button.dataset.tab === selected;
      button.setAttribute("aria-selected", String(active));
      button.tabIndex = active ? 0 : -1;
      if (active && focus) button.focus();
    });
    panels.forEach(panel => { panel.hidden = panel.dataset.tabPanel !== selected; });
    if (updateHash && location.hash !== `#${selected}`) history.replaceState(null, "", `#${selected}`);
    if (scroll) document.querySelector(".research-tabs")?.scrollIntoView({ block: "start", behavior: "smooth" });
  };
  buttons.forEach((button, index) => {
    button.addEventListener("click", () => activate(button.dataset.tab, { scroll: true }));
    button.addEventListener("keydown", event => {
      let nextIndex = null;
      if (event.key === "ArrowRight") nextIndex = (index + 1) % buttons.length;
      if (event.key === "ArrowLeft") nextIndex = (index - 1 + buttons.length) % buttons.length;
      if (event.key === "Home") nextIndex = 0;
      if (event.key === "End") nextIndex = buttons.length - 1;
      if (nextIndex === null) return;
      event.preventDefault();
      activate(buttons[nextIndex].dataset.tab, { focus: true, scroll: true });
    });
  });
  document.querySelectorAll("[data-open-tab]").forEach(link => {
    link.addEventListener("click", event => {
      event.preventDefault();
      activate(link.dataset.openTab, { scroll: true });
    });
  });
  window.addEventListener("hashchange", () => activate(nameFromHash(), { updateHash: false }));
  activate(nameFromHash(), { updateHash: false });
}

function metrics(target, items) {
  document.querySelector(target).innerHTML = items.map(([label, display, className = "", description = ""]) =>
    `<div class="metric"><span class="metric__label">${label}</span><span class="metric__value ${className}">${display}</span>${description ? `<p class="metric__description">${description}</p>` : ""}</div>`
  ).join("");
}

function summaryMetrics(target, items) {
  document.querySelector(target).innerHTML = items.map(([label, display, className = ""]) =>
    `<div class="summary-metric"><span class="summary-metric__label">${label}</span><span class="summary-metric__value ${className}">${display}</span></div>`
  ).join("");
}

function spxReferenceMetrics(target, items) {
  document.querySelector(target).innerHTML = items.map(({label, display, changes = [], className = ""}) =>
    `<div class="spx-reference-card"><span class="spx-reference-card__label">${label}</span><strong class="spx-reference-card__value ${className}">${display}</strong>${changes.map(change => `<span class="spx-reference-card__change ${change.className || ""}">${change.text}</span>`).join("")}</div>`
  ).join("");
}

function fullCreditProbability(probability, row) {
  const displayed = value(probability, percent);
  return probability !== null && probability !== undefined && Number.isFinite(Number(probability)) && ["BLACK_SCHOLES", "BLACK_SCHOLES_RECONSTRUCTED"].includes(row.probability_of_full_credit_source)
    ? `${displayed} <span title="Black–Scholes fallback from saved entry probability or entry delta/IV; reconstructed estimates use the forward-delta convention">(BS)</span>`
    : displayed;
}

function expiresToday(expiration, now = new Date()) {
  if (typeof expiration !== "string") return false;
  const normalized=expiration.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
  const parts=new Intl.DateTimeFormat("en-US", {timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now);
  const part=type=>parts.find(p=>p.type===type).value;
  return normalized === `${part("year")}-${part("month")}-${part("day")}`;
}

function isClosedTrade(row) {
  const status = String(row?.status || "").toUpperCase();
  return Boolean(row?.exit_time_et) || ["CLOSED", "SETTLED", "EXPIRED"].includes(status);
}

function tradeRowClasses(target, row) {
  const classes = [];
  if (["#trade-table", "#put-bump-trade-table"].includes(target) && expiresToday(row.expiration_date)) {
    classes.push("expiring-today");
  }
  if (target === "#meic-trade-table" && isClosedTrade(row)) {
    classes.push("closed-position");
  }
  return classes.join(" ");
}

function table(target, columns, rows, options = {}) {
  const node = document.querySelector(target);
  const isCompactEmpty = !rows.length && options.compactEmpty;
  node.classList.toggle("table-wrap--compact-empty", Boolean(isCompactEmpty));
  if (!rows.length) {
    node.innerHTML = `<div class="chart-empty">${options.emptyMessage || "No qualifying records are available."}</div>`;
    return;
  }
  node.innerHTML = `<table><thead><tr>${columns.map(c => `<th${c[4] ? ` title="${c[4]}"` : ""}>${c[0]}</th>`).join("")}</tr></thead><tbody>${rows.map(row =>
    `<tr class="${tradeRowClasses(target, row)}">${columns.map(c => `<td class="${c[2] ? c[2](row[c[1]]) : ""}">${c[3] ? c[3](row[c[1]], row) : (row[c[1]] ?? "—")}</td>`).join("")}</tr>`
  ).join("")}</tbody></table>`;
}

const compactRecordType = value => {
  const label = String(value || "");
  if (label.startsWith("Carried")) return "Carried";
  if (label === "Today" || label.startsWith("Entered") || label.startsWith("Candidate")) return "Today";
  return label || "—";
};
const compactStrategy = value => {
  const strategies = {
    IRON_CONDOR: ["IC", "Iron condor"],
    BULL_PUT_CREDIT_SPREAD: ["BPS", "Bull-put credit spread"],
    BEAR_CALL_CREDIT_SPREAD: ["BCS", "Bear-call credit spread"],
  };
  const [label, title] = strategies[value] || [String(value || "—").replaceAll("_", " "), ""];
  return title ? `<abbr title="${title}">${label}</abbr>` : label;
};
const compactStatus = value => ({
  ENTRY_PARTIAL: "Partial",
  EXIT_WORKING: "Exiting",
  ORDER_ATTEMPTED: "Attempted",
}[value] || String(value || "—").replaceAll("_", " "));
const compactExitReason = value => {
  const reasons = {
    MANUAL_EMERGENCY_EXIT: ["Emergency", "Manual emergency exit"],
    HARD_EXIT_TIME: ["Hard exit", "Hard-exit time"],
    PROFIT_TARGET: ["Target", "Profit target"],
    POSITION_STOP: ["Stop", "Position stop"],
    SHORT_STRIKE_TOUCH: ["Strike touch", "Short-strike touch"],
    SHORT_DELTA_EXIT: ["Delta exit", "Short-delta exit"],
    VOLATILITY_REBOUND: ["Vol rebound", "Volatility-rebound exit"],
  };
  const [label, title] = reasons[value] || [String(value || "—").replaceAll("_", " "), ""];
  return title ? `<abbr title="${title}">${label}</abbr>` : label;
};

function renderUnsuccessfulEntries(rows) {
  table("#unsuccessful-entry-attempts", [
    ["Time (ET)", "time_et", null, shortTime],
    ["Strategy", "strategy", null, v => String(v || "Unspecified").replaceAll("_", " ")],
    ["DTE at evaluation", "dte"],
    ["Failure stage", "stage", null, v => String(v || "Unknown").replaceAll("_", " ")],
    ["Broker submission", "submission", null, v => ({CONFIRMED_SUBMITTED: "Submitted", CONFIRMED_NOT_SUBMITTED: "Not submitted", UNKNOWN: "Unconfirmed"}[v] || "Unconfirmed")],
    ["Broker status", "broker_status"], ["Filled qty", "filled_quantity"],
    ["Requested credit (points)", "limit_credit", null, v => v == null ? "—" : Number(v).toFixed(2)],
    ["Capacity required", "capacity_required", null, v => value(v, money)],
    ["Capacity available", "capacity_available", null, v => value(v, money)],
    ["Capacity shortfall", "capacity_shortfall", null, v => value(v, money)],
    ["Explanation", "details"],
  ], rows || [], { compactEmpty: true, emptyMessage: "No unsuccessful entry attempts recorded for this session." });
}

function roundedTickAxis(minimum, maximum, options = {}) {
  const quantum = Math.max(Number(options.quantum) || 250, Number.EPSILON);
  const minimumTickCount = Math.max(2, Math.floor(Number(options.minimumTickCount) || 5));
  const maximumTickCount = Math.max(minimumTickCount, Math.floor(Number(options.maximumTickCount) || 10));
  const targetTickCount = Math.max(
    minimumTickCount,
    Math.min(maximumTickCount, Math.floor(Number(options.targetTickCount) || 7)),
  );
  const observedMinimum = options.includeZero ? Math.min(Number(minimum), 0) : Number(minimum);
  const observedMaximum = options.includeZero ? Math.max(Number(maximum), 0) : Number(maximum);
  const observedSpan = Math.max(observedMaximum - observedMinimum, quantum);
  let step = Math.max(
    quantum,
    Math.round((observedSpan / Math.max(targetTickCount - 1, 1)) / quantum) * quantum,
  );
  let low;
  let high;
  let tickCount;
  const calculateBounds = () => {
    low = Math.floor(observedMinimum / step) * step;
    high = Math.ceil(observedMaximum / step) * step;
    if (low === high) high = low + step;
    tickCount = Math.round((high - low) / step) + 1;
  };
  calculateBounds();
  while (tickCount > maximumTickCount) {
    step += quantum;
    calculateBounds();
  }
  while (tickCount < minimumTickCount) {
    const lowerPadding = observedMinimum - low;
    const upperPadding = high - observedMaximum;
    if (lowerPadding <= upperPadding) low -= step;
    else high += step;
    tickCount += 1;
  }
  return {
    minimum: low,
    maximum: high,
    step,
    ticks: Array.from({ length: tickCount }, (_, index) => low + index * step),
  };
}

function lineChart(target, series, options = {}) {
  const node = document.querySelector(target);
  const chartPoints = s => s.rows.map(r => {
    const rawY = r[s.y];
    return {
      t: new Date(r[s.x]).getTime(),
      y: rawY === null || rawY === undefined || rawY === "" ? null : Number(rawY),
      row: r,
    };
  }).filter(p => Number.isFinite(p.t) && Number.isFinite(p.y));
  const leftSeries = series.filter(s => s.axis !== "right");
  const rightSeries = series.filter(s => s.axis === "right");
  const leftPoints = leftSeries.flatMap(chartPoints);
  const rightPoints = rightSeries.flatMap(chartPoints);
  const all = [...leftPoints, ...rightPoints];
  if (!all.length) { node.innerHTML = `<div class="chart-empty">No chart data are available for this period.</div>`; return; }
  const width = 1000, height = options.height || 310, pad = { l: 76, r: rightPoints.length ? 76 : 24, t: 18, b: options.sessionDateAxis ? 66 : 42 };
  const verticalRuleTimes = (options.verticalRules || [])
    .map(rule => new Date(rule.time).getTime())
    .filter(Number.isFinite);
  const domainTimes = [...all.map(point => point.t), ...verticalRuleTimes];
  const minT = Math.min(...domainTimes), maxT = Math.max(...domainTimes);
  const orderedTimes = [...new Set(all.map(point => point.t))].sort((left, right) => left - right);
  const tradingTimeIndex = new Map(orderedTimes.map((value, index) => [value, index]));
  const observedMinY = leftPoints.length ? Math.min(...leftPoints.map(p => p.y)) : 0;
  const observedMaxY = leftPoints.length ? Math.max(...leftPoints.map(p => p.y)) : 0;
  const minY0 = options.includeZero ? Math.min(observedMinY, 0) : observedMinY;
  const maxY0 = options.includeZero ? Math.max(observedMaxY, 0) : observedMaxY;
  const steppedBounds = (minimum, maximum, step, includeZero = false) => {
    let low = includeZero ? Math.min(minimum, 0) : minimum;
    let high = includeZero ? Math.max(maximum, 0) : maximum;
    low = Math.floor(low / step) * step;
    high = Math.ceil(high / step) * step;
    if (low === high) { low -= step; high += step; }
    return [low, high];
  };
  const roundedLeftAxis = options.leftTickQuantum
    ? roundedTickAxis(minY0, maxY0, {
      quantum: options.leftTickQuantum,
      minimumTickCount: options.leftTickMinimumCount,
      maximumTickCount: options.leftTickMaximumCount,
      targetTickCount: options.leftTickTargetCount,
      includeZero: options.includeZero,
    })
    : null;
  const leftBounds = roundedLeftAxis
    ? [roundedLeftAxis.minimum, roundedLeftAxis.maximum]
    : options.leftTickStep
    ? steppedBounds(minY0, maxY0, options.leftTickStep, options.includeZero)
    : (() => { const range = Math.max(maxY0 - minY0, 1); return [minY0 - range * .08, maxY0 + range * .08]; })();
  const minY = leftBounds[0], maxY = leftBounds[1];
  const rightObservedMin = rightPoints.length ? Math.min(...rightPoints.map(p => p.y)) : 0;
  const rightObservedMax = rightPoints.length ? Math.max(...rightPoints.map(p => p.y)) : 0;
  const rightBounds = rightPoints.length
    ? (options.rightTickStep
      ? steppedBounds(
        rightObservedMin, rightObservedMax, options.rightTickStep,
        options.rightIncludeZero,
      )
      : (() => { const range = Math.max(rightObservedMax - rightObservedMin, 1); return [rightObservedMin - range * .08, rightObservedMax + range * .08]; })())
    : [0, 1];
  const easternDateParts = timestamp => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(new Date(timestamp));
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
  };
  const sessionDateLabel = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", month: "short", day: "numeric",
  });
  const sessionGroups = (() => {
    if (!options.sessionDateAxis) return [];
    const groups = [];
    orderedTimes.forEach(timestamp => {
      const key = easternDateParts(timestamp);
      const prior = groups[groups.length - 1];
      if (prior?.key === key) prior.times.push(timestamp);
      else groups.push({key, times: [timestamp]});
    });
    return groups;
  })();
  const sessionPositions = new Map();
  sessionGroups.forEach((group, sessionIndex) => {
    const denominator = Math.max(group.times.length - 1, 1);
    group.times.forEach((timestamp, observationIndex) => {
      const withinSession = group.times.length === 1
        ? 0.5
        : 0.05 + 0.90 * observationIndex / denominator;
      sessionPositions.set(
        timestamp,
        (sessionIndex + withinSession) / Math.max(sessionGroups.length, 1),
      );
    });
  });
  const x = t => {
    const sessionFraction = sessionPositions.get(t);
    const fraction = options.sessionDateAxis && Number.isFinite(sessionFraction)
      ? sessionFraction
      : options.compressTimeGaps
      ? (tradingTimeIndex.get(t) || 0) / Math.max(orderedTimes.length - 1, 1)
      : (t - minT) / Math.max(maxT - minT, 1);
    return pad.l + fraction * (width - pad.l - pad.r);
  };
  const sessionSeparators = sessionGroups.slice(1).map((group, index) => {
    const boundary = pad.l + (index + 1) / sessionGroups.length * (width - pad.l - pad.r);
    return `<line x1="${boundary.toFixed(1)}" x2="${boundary.toFixed(1)}" y1="${pad.t}" y2="${height-pad.b}" stroke="#98A2B3" stroke-width="1" stroke-opacity="0.65" stroke-dasharray="2 4"/>`;
  }).join("");
  const sessionDateLabels = sessionGroups.map((group, index) => {
    const midpoint = pad.l + (index + 0.5) / sessionGroups.length * (width - pad.l - pad.r);
    const label = sessionDateLabel.format(new Date(group.times[0]));
    return `<text transform="translate(${midpoint.toFixed(1)},${height-12}) rotate(-28)" text-anchor="end" fill="#667085" font-size="12">${label}</text>`;
  }).join("");
  const y = v => pad.t + (maxY - v) / Math.max(maxY - minY, 1) * (height - pad.t - pad.b);
  const rightY = v => pad.t + (rightBounds[1] - v) / Math.max(rightBounds[1] - rightBounds[0], 1) * (height - pad.t - pad.b);
  const axisTicks = (minimum, maximum, step) => step
    ? Array.from({ length: Math.round((maximum - minimum) / step) + 1 }, (_, i) => minimum + i * step)
    : Array.from({ length: 5 }, (_, i) => minimum + (maximum - minimum) * i / 4);
  const ticks = roundedLeftAxis?.ticks || axisTicks(minY, maxY, options.leftTickStep);
  const rightTicks = rightPoints.length ? axisTicks(rightBounds[0], rightBounds[1], options.rightTickStep) : [];
  const relativeAreas = series.map(s => {
    if (!s.shadeRelativeToFirst) return "";
    const points = chartPoints(s);
    if (points.length < 2) return "";
    const seriesY = s.axis === "right" ? rightY : y;
    const baseline = points[0].y;
    const baselineY = seriesY(baseline);
    const polygon = (left, right, color) => `<path class="spx-opening-area" d="M${x(left.t).toFixed(1)},${seriesY(left.y).toFixed(1)} L${x(right.t).toFixed(1)},${seriesY(right.y).toFixed(1)} L${x(right.t).toFixed(1)},${baselineY.toFixed(1)} L${x(left.t).toFixed(1)},${baselineY.toFixed(1)} Z" fill="${color}" fill-opacity="0.16" stroke="none"/>`;
    const regions = [];
    for (let i = 1; i < points.length; i += 1) {
      const left = points[i - 1], right = points[i];
      const leftDifference = left.y - baseline, rightDifference = right.y - baseline;
      if (leftDifference * rightDifference < 0) {
        const crossingFraction = -leftDifference / (rightDifference - leftDifference);
        const crossing = { t: left.t + (right.t - left.t) * crossingFraction, y: baseline };
        regions.push(polygon(left, crossing, leftDifference > 0 ? s.aboveColor : s.belowColor));
        regions.push(polygon(crossing, right, rightDifference > 0 ? s.aboveColor : s.belowColor));
      } else {
        const midpointDifference = (leftDifference + rightDifference) / 2;
        if (midpointDifference !== 0) regions.push(polygon(left, right, midpointDifference > 0 ? s.aboveColor : s.belowColor));
      }
    }
    return `<g aria-label="${s.label} area relative to opening level">${regions.join("")}<line x1="${pad.l}" x2="${width-pad.r}" y1="${baselineY.toFixed(1)}" y2="${baselineY.toFixed(1)}" stroke="${s.color}" stroke-width="1" stroke-dasharray="4 4" opacity="0.8"><title>${s.label} opening level ${number.format(baseline)}</title></line></g>`;
  }).join("");
  const regimeShading = (() => {
    const settings = options.regimeShading;
    if (!settings || !Array.isArray(settings.rows)) return "";
    const points = settings.rows.map(row => ({
      t: new Date(row[settings.x]).getTime(),
      regime: String(row[settings.field] || ""),
    })).filter(point => Number.isFinite(point.t) && tradingTimeIndex.has(point.t) && point.regime);
    const unique = [...new Map(points.map(point => [point.t, point])).values()]
      .sort((left, right) => left.t - right.t);
    if (!unique.length) return "";
    const opacity = Number.isFinite(Number(settings.opacity)) ? Number(settings.opacity) : 0.04;
    const bands = [];
    unique.forEach((point, index) => {
      const center = x(point.t);
      const left = index === 0
        ? pad.l
        : (x(unique[index - 1].t) + center) / 2;
      const right = index === unique.length - 1
        ? width - pad.r
        : (center + x(unique[index + 1].t)) / 2;
      const prior = bands[bands.length - 1];
      if (prior && prior.regime === point.regime) prior.right = right;
      else bands.push({regime: point.regime, left, right});
    });
    return bands.map(band => {
      const color = settings.colors?.[band.regime] || settings.colors?.Unavailable || "#98A2B3";
      const left = Math.max(pad.l, band.left - 0.25);
      const right = Math.min(width - pad.r, band.right + 0.25);
      return `<rect x="${left.toFixed(1)}" y="${pad.t}" width="${Math.max(0, right-left).toFixed(1)}" height="${height-pad.t-pad.b}" fill="${color}" fill-opacity="${opacity}"><title>VIX regime: ${band.regime}</title></rect>`;
    }).join("");
  })();
  const paths = series.map(s => {
    const points = chartPoints(s), seriesY = s.axis === "right" ? rightY : y;
    if (s.dashCarriedForward) {
      const segments=[];
      for(let i=1;i<points.length;i+=1){
        const left=points[i-1],right=points[i];
        const leftHeld=Boolean(left.row?.is_carried_forward),rightHeld=Boolean(right.row?.is_carried_forward);
        const leftEstimated=Boolean(left.row?.is_estimated_mark),rightEstimated=Boolean(right.row?.is_estimated_mark);
        if(leftHeld && !rightHeld){
          segments.push(`<path d="M${x(left.t).toFixed(1)},${seriesY(left.y).toFixed(1)} L${x(right.t).toFixed(1)},${seriesY(left.y).toFixed(1)}" fill="none" stroke="${s.color}" stroke-width="${s.width||2.5}" stroke-dasharray="7 5" vector-effect="non-scaling-stroke"><title>${s.label} · held at last accounting mark until ${shortTime(right.t)}</title></path>`);
          const estimateDash=rightEstimated?' stroke-dasharray="3 3"':'';
          segments.push(`<path d="M${x(right.t).toFixed(1)},${seriesY(left.y).toFixed(1)} L${x(right.t).toFixed(1)},${seriesY(right.y).toFixed(1)}" fill="none" stroke="${s.color}" stroke-width="${s.width||2.5}"${estimateDash} vector-effect="non-scaling-stroke"/>`);
          continue;
        }
        const held=leftHeld||rightHeld,estimated=leftEstimated||rightEstimated;
        const dash=held?' stroke-dasharray="7 5"':estimated?' stroke-dasharray="3 3"':'';
        const qualityTitle=held?`<title>${s.label} · held at last accounting mark</title>`:estimated?`<title>${s.label} · estimated zero-bid midpoint</title>`:"";
        segments.push(`<path d="M${x(left.t).toFixed(1)},${seriesY(left.y).toFixed(1)} L${x(right.t).toFixed(1)},${seriesY(right.y).toFixed(1)}" fill="none" stroke="${s.color}" stroke-width="${s.width||2.5}"${dash} vector-effect="non-scaling-stroke">${qualityTitle}</path>`);
      }
      return segments.join("");
    }
    return `<path d="${points.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${seriesY(p.y).toFixed(1)}`).join(" ")}" fill="none" stroke="${s.color}" stroke-width="${s.width || 2.5}" ${s.dash ? `stroke-dasharray="${s.dash}"` : ""} vector-effect="non-scaling-stroke"/>`;
  }).join("");
  const markers = (options.markers || []).map(marker => {
    const t = new Date(marker.time_et).getTime(), v = Number(marker.net_pnl);
    if (!Number.isFinite(t) || !Number.isFinite(v)) return "";
    const cx = x(t), cy = y(v), color = marker.event === "Exit" ? "#c62828" : marker.event === "Wing exit" ? "#f76915" : "#2e7d32";
    if (marker.event === "Exit") {
      return `<rect x="${(cx-5).toFixed(1)}" y="${(cy-5).toFixed(1)}" width="10" height="10" rx="1" fill="${color}" stroke="white" stroke-width="1.5"><title>${marker.position} Position complete · ${money.format(v)}</title></rect>`;
    }
    if (marker.event === "Wing exit") {
      const detail = marker.event_detail || "MEIC wing exit";
      return `<path d="M${cx.toFixed(1)},${(cy-7).toFixed(1)} L${(cx+7).toFixed(1)},${cy.toFixed(1)} L${cx.toFixed(1)},${(cy+7).toFixed(1)} L${(cx-7).toFixed(1)},${cy.toFixed(1)} Z" fill="${color}" stroke="white" stroke-width="1.5"><title>${marker.position} ${detail} · ${money.format(v)}</title></path>`;
    }
    return `<path d="M${cx.toFixed(1)},${(cy-6).toFixed(1)} L${(cx-6).toFixed(1)},${(cy+5).toFixed(1)} L${(cx+6).toFixed(1)},${(cy+5).toFixed(1)} Z" fill="${color}" stroke="white" stroke-width="1.5"><title>${marker.position} Entry · ${money.format(v)}</title></path>`;
  }).join("");
  const verticalRules = (options.verticalRules || []).map(rule => {
    const t = new Date(rule.time).getTime();
    if (!Number.isFinite(t) || t < minT || t > maxT) return "";
    const ruleX = x(t), color = rule.color || "#667085";
    return `<line x1="${ruleX.toFixed(1)}" x2="${ruleX.toFixed(1)}" y1="${pad.t}" y2="${height-pad.b}" stroke="${color}" stroke-width="${rule.width || 1.75}" stroke-dasharray="${rule.dash || "6 5"}"/><text x="${(ruleX-7).toFixed(1)}" y="${pad.t+13}" text-anchor="end" fill="${color}" font-size="12" font-weight="700">${rule.label || "Reference time"}</text>`;
  }).join("");
  const zero = minY <= 0 && maxY >= 0 ? `<line x1="${pad.l}" x2="${width-pad.r}" y1="${y(0)}" y2="${y(0)}" stroke="#7b8495" stroke-width="1.75"/>` : "";
  node.innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${options.label || "Time series"}">
    ${regimeShading}${sessionSeparators}
    ${ticks.map(v => `<line x1="${pad.l}" x2="${width-pad.r}" y1="${y(v)}" y2="${y(v)}" stroke="#e4dfd6"/><text x="${pad.l-10}" y="${y(v)+4}" text-anchor="end" fill="#667085" font-size="12">${options.money ? money.format(v) : number.format(v)}</text>`).join("")}
    ${rightTicks.map(v => `<line x1="${width-pad.r}" x2="${width-pad.r+5}" y1="${rightY(v)}" y2="${rightY(v)}" stroke="#667085"/><text x="${width-pad.r+10}" y="${rightY(v)+4}" fill="#667085" font-size="12">${number.format(v)}${options.rightTickSuffix || ""}</text>`).join("")}
    ${relativeAreas}${zero}${verticalRules}${paths}${markers}
    ${options.sessionDateAxis ? sessionDateLabels : `<text x="${pad.l}" y="${height-12}" fill="#667085" font-size="12">${shortTime(minT)}</text><text x="${width-pad.r}" y="${height-12}" text-anchor="end" fill="#667085" font-size="12">${shortTime(maxT)}</text>`}
  </svg><div class="chart-legend">${series.filter((s,i,a)=>a.findIndex(t=>(t.legendLabel||t.label)===(s.legendLabel||s.label))===i).map(s => `<span class="legend-key${s.dash ? " legend-key--dashed" : ""}" style="--key:${s.color}">${s.legendLabel || s.label}</span>`).join("")}${options.regimeShading ? Object.entries(options.regimeShading.colors || {}).filter(([label]) => label !== "Unavailable").map(([label,color]) => `<span class="legend-key legend-key--regime" style="--key:${color}">${label} VIX</span>`).join("") : ""}${options.estimatedMarkLegend ? '<span class="legend-key legend-key--estimated" style="--key:#667085">Estimated zero-bid midpoint</span>' : ''}${options.carriedForwardLegend ? '<span class="legend-key legend-key--dashed" style="--key:#667085">Held at last accounting mark</span>' : ''}</div>`;
}

function portfolioDailyChart(target, rows, expectedHistory = [], intradayHistory = []) {
  // Refuse old marked-to-market snapshots; only matched settled-trade totals.
  rows = (rows || []).filter(row => row.basis === "SETTLED_TRADES_ONLY");
  const node = document.querySelector(target);
  const finite = v => v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v));
  if (!(rows || []).length) {
    node.innerHTML = '<div class="chart-empty">No portfolio session history is available.</div>';
    return;
  }
  // Saved aggregate marks include closed positions at realized value plus open marks.
  const intraday = intradayHistory.filter(r => r.time_et && finite(r.net_pnl));
  const sessions = new Map(rows.map(r => [r.date, r]));
  intraday.forEach(r => {
    const day = r.time_et.slice(0, 10);
    if (!sessions.has(day)) sessions.set(day, {date:day, realized_net_pnl:null, net_pnl:null, expected_net_pnl:null});
  });
  rows = [...sessions.values()].sort((a,b)=>a.date.localeCompare(b.date));
  const width = 1000, height = 365, pad = {l: 96, r: 100, t: 30, b: 66};
  const plotWidth = width-pad.l-pad.r, plotHeight = height-pad.t-pad.b;
  const x = i => pad.l+(i+.5)*plotWidth/rows.length;
  const intradayPoints = intraday.slice()
    .sort((a,b)=>Date.parse(a.time_et)-Date.parse(b.time_et))
    .map(r=>{
      const day=r.time_et.slice(0,10),index=rows.findIndex(session=>session.date===day);
      const clock=r.time_et.slice(11,19).split(":").map(Number);
      const fraction=Math.max(0,Math.min(1,(clock[0]*60+clock[1]+clock[2]/60-570)/390));
      return {...r,day,index,stamp:new Date(r.time_et),px:pad.l+(index+.1+.8*fraction)*plotWidth/rows.length};
    })
    .filter(point=>point.index>=0);
  const totalSessionAnchors=new Map();
  intradayPoints.forEach(point=>totalSessionAnchors.set(point.day,point));
  // Settled/expected cumulative values are session-close quantities.  Put
  // their points at the exact horizontal coordinate of that session's final
  // TOTAL mark; use the right edge only when no TOTAL mark exists.
  const cumulativeX=(row,index)=>totalSessionAnchors.get(row.date)?.px
    ?? (pad.l+(index+.9)*plotWidth/rows.length);
  const bounds = values => {
    const maximum = Math.max(1, ...values.filter(finite).map(v => Math.abs(Number(v))));
    const rawStep = maximum/3, power = 10**Math.floor(Math.log10(rawStep));
    const ratio = rawStep/power;
    const step = (ratio<=1 ? 1 : ratio<=2 ? 2 : ratio<=5 ? 5 : 10)*power;
    return {maximum: Math.ceil(maximum/step)*step, step};
  };
  const left = bounds(rows.map(r=>r.realized_net_pnl)), right = bounds([...rows.flatMap(r=>[r.net_pnl,r.expected_net_pnl]), ...intraday.map(r=>r.net_pnl)]);
  const scale = (v,b) => pad.t+(b.maximum-Number(v))/(2*b.maximum)*plotHeight;
  const y = v=>scale(v,left), ry = v=>scale(v,right);
  const ticks = b => Array.from({length:2*Math.round(b.maximum/b.step)+1},(_,i)=>-b.maximum+i*b.step);
  const grid = ticks(left).map(v=>`<line x1="${pad.l}" x2="${width-pad.r}" y1="${y(v)}" y2="${y(v)}" stroke="#e4dfd6"/><text x="${pad.l-10}" y="${y(v)+4}" text-anchor="end" fill="#667085" font-size="12">${money.format(v)}</text>`).join("");
  const rightTicks = ticks(right).map(v=>`<text x="${width-pad.r+10}" y="${ry(v)+4}" fill="#333ed4" font-size="12">${money.format(v)}</text>`).join("");
  const barWidth = Math.min(60,plotWidth/rows.length*.65);
  const bars = rows.map((r,i)=> {
    if (!finite(r.realized_net_pnl)) return "";
    const amount = Number(r.realized_net_pnl), top = Math.min(y(0),y(amount));
    const color = amount>0 ? "#2fa236" : amount<0 ? "#dc2626" : "#8b939f";
    return `<rect data-session="${r.date}" data-realized="${amount}" x="${x(i)-barWidth/2}" y="${top}" width="${barWidth}" height="${Math.max(1,Math.abs(y(amount)-y(0)))}" fill="${color}" fill-opacity="0.65"><title>${r.date}: realized net P&amp;L ${money.format(amount)} · ${r.closed_trades || 0} closed trade(s)</title></rect>`;
  }).join("");
  let drawing = false;
  const path = rows.map((r,i)=>{
    if (!finite(r.net_pnl)) { drawing=false;return ""; }
    const move = drawing ? "L" : "M"; drawing=true;
    return `${move}${cumulativeX(r,i).toFixed(2)},${ry(r.net_pnl).toFixed(2)}`;
  }).join(" ");
  const dots = rows.map((r,i)=>finite(r.net_pnl) ? `<circle data-series="cumulative-settled" data-session="${r.date}" cx="${cumulativeX(r,i)}" cy="${ry(r.net_pnl)}" r="3.5" fill="#333ed4"><title>${r.date}: cumulative settled net P&amp;L ${money.format(r.net_pnl)}</title></circle>` : "").join("");
  let expectedDrawing = false;
  const expectedPath = rows.map((r,i)=>{
    if (!finite(r.expected_net_pnl)) { expectedDrawing=false;return ""; }
    const move = expectedDrawing ? "L" : "M"; expectedDrawing=true;
    return `${move}${cumulativeX(r,i).toFixed(2)},${ry(r.expected_net_pnl).toFixed(2)}`;
  }).join(" ");
  const expectedDots = rows.map((r,i)=>finite(r.expected_net_pnl) ? `<circle data-series="cumulative-expected" data-session="${r.date}" cx="${cumulativeX(r,i)}" cy="${ry(r.expected_net_pnl)}" r="3" fill="#7c3aed"><title>${r.date}: cumulative saved expected net P&amp;L for settled trades ${money.format(r.expected_net_pnl)}</title></circle>` : "").join("");
  let previousMark = null;
  let previousPoint = null;
  const overnightSegments = [];
  const intradayPath = intradayPoints.map(r=>{
    const contiguous=previousMark && previousMark.day===r.day && r.stamp-previousMark.stamp<=15*60*1000;
    const point=`${r.px.toFixed(2)},${ry(r.net_pnl).toFixed(2)}`;
    if(previousMark && previousMark.day!==r.day) overnightSegments.push(`M${previousPoint} L${point}`);
    previousPoint=point;
    previousMark=r;
    return `${contiguous ? "L" : "M"}${r.px.toFixed(2)},${ry(r.net_pnl).toFixed(2)}`;
  }).join(" ");
  const totalAnchorDots=[...totalSessionAnchors.values()].map(r=>`<circle data-series="total-session-anchor" data-session="${r.day}" cx="${r.px}" cy="${ry(r.net_pnl)}" r="3" fill="#707780"><title>${r.day}: final saved TOTAL P&amp;L ${money.format(r.net_pnl)}</title></circle>`).join("");
  const dateFormat = new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",timeZone:"UTC"});
  const interval = Math.max(1,Math.ceil(rows.length/8));
  const labels = rows.map((r,i)=>(i%interval===0 || i===rows.length-1) ? `<text x="${x(i)}" y="${height-39}" text-anchor="middle" fill="#667085" font-size="12">${dateFormat.format(new Date(r.date+"T12:00:00Z"))}</text>` : "").join("");
  node.innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Daily realized P&amp;L bars, cumulative settled net P&amp;L and cumulative expected P&amp;L by trading session">
    ${grid}${rightTicks}
    <line data-zero-axis="left" x1="${pad.l}" x2="${width-pad.r}" y1="${y(0)}" y2="${y(0)}" stroke="#7b8495" stroke-width="1.75"/>
    ${bars}<path data-series="intraday-total" d="${intradayPath}" stroke="#707780" stroke-width="2.3" stroke-opacity="0.6" fill="none" vector-effect="non-scaling-stroke"/><path data-series="overnight-total" d="${overnightSegments.join(" ")}" stroke="#707780" stroke-width="2.3" stroke-opacity="0.6" stroke-dasharray="5 4" fill="none" vector-effect="non-scaling-stroke"/>${totalAnchorDots}<path data-series="cumulative-settled" d="${path}" stroke="#333ed4" stroke-width="3" fill="none" vector-effect="non-scaling-stroke"/>${dots}<path data-series="expected" d="${expectedPath}" stroke="#7c3aed" stroke-dasharray="6 4" stroke-width="2.5" fill="none" vector-effect="non-scaling-stroke"/>${expectedDots}${labels}
    <text transform="translate(17,${pad.t+plotHeight/2}) rotate(-90)" text-anchor="middle" fill="#667085" font-size="12">Daily realized P&amp;L ($) · left</text>
    <text transform="translate(${width-12},${pad.t+plotHeight/2}) rotate(90)" text-anchor="middle" fill="#333ed4" font-size="12">Total / expected P&amp;L ($) · right</text>
    <text x="${width/2}" y="${height-10}" text-anchor="middle" fill="#667085" font-size="12">Trading sessions (ET; non-market days omitted)</text>
  </svg><div class="chart-legend"><span class="legend-key" style="--key:#2fa236">Positive realized P&amp;L · left</span><span class="legend-key" style="--key:#dc2626">Negative realized P&amp;L · left</span><span class="legend-key" style="--key:#333ed4">Cumulative settled net P&amp;L · right</span><span class="legend-key" style="--key:#7c3aed">Expected P&amp;L (dashed) · settled trades · right</span><span class="legend-key" style="--key:#707780">Total P&amp;L including unrealized · intraday · right</span></div>`;
}

function positionOutcomeChart(target, rows) {
  const node = document.querySelector(target);
  const finite = value => value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value));
  const positions = (rows || []).filter(row => row.entry_time_et && [
    row.allocation, row.maximum_profit, row.base_expected_net_pnl,
    row.unrealized_net_pnl, row.realized_net_pnl,
    row.maximum_unrealized_pnl, row.minimum_unrealized_pnl,
  ].some(finite));
  if (!positions.length) {
    node.innerHTML = '<div class="chart-empty">No filled-position outcome data are available.</div>';
    return;
  }
  const values = positions.flatMap(row => [
    finite(row.allocation) ? -Number(row.allocation) : null,
    row.maximum_profit, row.base_expected_net_pnl, row.unrealized_net_pnl,
    row.realized_net_pnl, row.maximum_unrealized_pnl, row.minimum_unrealized_pnl,
  ].filter(finite).map(Number));
  const rawMin = Math.min(0, ...values), rawMax = Math.max(0, ...values);
  const magnitude = Math.max(Math.abs(rawMin), Math.abs(rawMax), 1);
  const tickStep = magnitude > 5000 ? 1000 : magnitude > 2000 ? 500 : magnitude > 750 ? 250 : magnitude > 300 ? 100 : 50;
  let minValue = Math.floor(rawMin / tickStep) * tickStep;
  let maxValue = Math.ceil(rawMax / tickStep) * tickStep;
  if (minValue === maxValue) { minValue -= tickStep; maxValue += tickStep; }
  const width = 1000, rowHeight = 52, height = 64 + positions.length * rowHeight;
  const pad = { l: 118, r: 26, t: 24, b: 40 };
  const x = value => pad.l + (Number(value) - minValue) / (maxValue - minValue) * (width - pad.l - pad.r);
  const y = index => pad.t + index * rowHeight + rowHeight / 2;
  const ticks = Array.from(
    { length: Math.round((maxValue - minValue) / tickStep) + 1 },
    (_, index) => minValue + index * tickStep,
  );
  const title = (row, label, value) => `${row.position} · ${row.strategy || "Strategy unavailable"} · ${label}: ${money.format(Number(value))}`;
  const expiryBackgrounds = positions.map((row,index) => expiresToday(row.expiration_date)
    ? `<rect x="0" y="${pad.t+index*rowHeight}" width="${width}" height="${rowHeight}" class="outcome-expiring-today"/>` : "").join("");
  const rowMarks = positions.map((row, index) => {
    const cy = y(index);
    const allocation = finite(row.allocation) ? -Number(row.allocation) : null;
    const maximum = finite(row.maximum_profit) ? Number(row.maximum_profit) : null;
    const observedMin = finite(row.minimum_unrealized_pnl) ? Number(row.minimum_unrealized_pnl) : null;
    const observedMax = finite(row.maximum_unrealized_pnl) ? Number(row.maximum_unrealized_pnl) : null;
    const envelope = allocation !== null && maximum !== null
      ? `<line x1="${x(allocation)}" x2="${x(maximum)}" y1="${cy}" y2="${cy}" class="outcome-envelope"><title>${row.position} risk/reward range: ${money.format(allocation)} to ${money.format(maximum)}</title></line>
         <line x1="${x(allocation)}" x2="${x(allocation)}" y1="${cy-9}" y2="${cy+9}" class="outcome-allocation"><title>${title(row, "Negative allocation", allocation)}</title></line>
         <line x1="${x(maximum)}" x2="${x(maximum)}" y1="${cy-9}" y2="${cy+9}" class="outcome-maximum"><title>${title(row, "Maximum profit", maximum)}</title></line>`
      : "";
    const observed = observedMin !== null && observedMax !== null
      ? `<line x1="${x(observedMin)}" x2="${x(observedMax)}" y1="${cy}" y2="${cy}" class="outcome-observed"><title>${row.position} observed P&amp;L: ${money.format(observedMin)} to ${money.format(observedMax)}</title></line>
         <circle cx="${x(observedMin)}" cy="${cy}" r="3" class="outcome-observed-point"><title>${title(row, "Worst unrealized", observedMin)}</title></circle>
         <circle cx="${x(observedMax)}" cy="${cy}" r="3" class="outcome-observed-point"><title>${title(row, "Best unrealized", observedMax)}</title></circle>`
      : "";
    const base = finite(row.base_expected_net_pnl) ? Number(row.base_expected_net_pnl) : null;
    const unrealized = finite(row.unrealized_net_pnl) ? Number(row.unrealized_net_pnl) : null;
    const status = String(row.status || "").toUpperCase();
    const isClosed = Boolean(row.exit_time_et) || ["CLOSED", "SETTLED", "EXPIRED"].includes(status);
    const realized = isClosed && finite(row.realized_net_pnl) ? Number(row.realized_net_pnl) : null;
    const baseMark = base === null ? "" : `<path d="M${x(base)},${cy-6} L${x(base)+6},${cy} L${x(base)},${cy+6} L${x(base)-6},${cy} Z" class="outcome-base"><title>${title(row, "Base expected", base)}</title></path>`;
    const unrealizedMark = unrealized === null ? "" : `<circle cx="${x(unrealized)}" cy="${cy}" r="5" class="outcome-unrealized"><title>${title(row, "Unrealized", unrealized)}</title></circle>`;
    const realizedMark = realized === null ? "" : `<rect x="${x(realized)-5}" y="${cy-5}" width="10" height="10" rx="1" class="outcome-realized"><title>${title(row, "Realized", realized)}</title></rect>`;
    return `<text x="${pad.l-12}" y="${cy+4}" text-anchor="end" class="outcome-row-label">${row.position}</text>${envelope}${observed}${baseMark}${unrealizedMark}${realizedMark}`;
  }).join("");
  node.innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Position risk, expected value, and observed profit and loss map">
    ${expiryBackgrounds}
    ${ticks.map(value => `<line x1="${x(value)}" x2="${x(value)}" y1="${pad.t-8}" y2="${height-pad.b}" class="outcome-grid${value === 0 ? " outcome-zero" : ""}"/><text x="${x(value)}" y="${height-14}" text-anchor="middle" class="outcome-axis-label">${money.format(value)}</text>`).join("")}
    ${rowMarks}
  </svg><div class="chart-legend outcome-legend">
    <span class="legend-key" style="--key:#d0d5dd">Allocation to maximum profit</span>
    <span class="legend-key" style="--key:#333ed4">Observed worst/best</span>
    <span class="legend-symbol legend-symbol--base">Base expected</span>
    <span class="legend-symbol legend-symbol--unrealized">Unrealized</span>
    <span class="legend-symbol legend-symbol--realized">Realized</span>
  </div>`;
}

const escapeText = value => String(value ?? "").replace(/[&<>"']/g, character => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[character]));

function funnelHeatmap(target, rows) {
  rows = rows.filter(row => !["Terminal-payoff survivors", "Quadrature survivors"].includes(row.stage));
  const node = document.querySelector(target);
  if (!rows.length) {
    node.innerHTML = '<div class="chart-empty">No funnel observations are available for this period.</div>';
    return;
  }
  const stages = ["Candidates examined", "Terminal positive", "Path confirmed", "Eligible", "Entry orders submitted", "Entries filled", "Open positions"];
  const labels = [...new Set(rows.map(row => {
    const strategy = String(row.strategy || "UNATTRIBUTED").replaceAll("_", " ");
    const dte = /^\d+$/.test(String(row.dte)) ? `${row.dte}DTE` : "Unattributed";
    return `${strategy} · ${dte}`;
  }))].sort((left, right) => left.localeCompare(right, undefined, { numeric: true }));
  const lookup = new Map(rows.map(row => {
    const strategy = String(row.strategy || "UNATTRIBUTED").replaceAll("_", " ");
    const dte = /^\d+$/.test(String(row.dte)) ? `${row.dte}DTE` : "Unattributed";
    return [[row.stage, `${strategy} · ${dte}`].join("||"), Number(row.count) || 0];
  }));
  const cellWidth = 122, cellHeight = 34;
  const pad = { l: 248, r: 18, t: 104, b: 26 };
  const width = pad.l + stages.length * cellWidth + pad.r;
  const height = pad.t + labels.length * cellHeight + pad.b;
  const maximum = Math.max(1, ...rows.map(row => Number(row.count) || 0));
  const cells = labels.flatMap((label, rowIndex) => stages.map((stage, columnIndex) => {
    const count = lookup.get([stage, label].join("||")) || 0;
    const intensity = count ? .14 + .86 * Math.log1p(count) / Math.log1p(maximum) : 0;
    const x = pad.l + columnIndex * cellWidth, y = pad.t + rowIndex * cellHeight;
    return `<rect x="${x}" y="${y}" width="${cellWidth-3}" height="${cellHeight-3}" rx="3" fill="#333ed4" style="fill-opacity:${intensity.toFixed(3)}"><title>${escapeText(stage)} · ${escapeText(label)}: ${number.format(count)}</title></rect>${count ? `<text x="${x+(cellWidth-3)/2}" y="${y+21}" text-anchor="middle" fill="${intensity > .56 ? "white" : "#172033"}" font-size="11" font-weight="700">${number.format(count)}</text>` : ""}`;
  })).join("");
  node.innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Candidate funnel counts by strategy and DTE">
    ${stages.map((stage, index) => `<text transform="translate(${pad.l + index*cellWidth + 16},${pad.t-12}) rotate(-38)" font-size="12" font-weight="700" fill="#667085">${escapeText(stage)}</text>`).join("")}
    ${labels.map((label, index) => `<text x="${pad.l-10}" y="${pad.t+index*cellHeight+21}" text-anchor="end" font-size="11" font-weight="700" fill="#667085">${escapeText(label)}</text>`).join("")}
    ${cells}
  </svg>`;
}

function rejectionBarChart(target, rows) {
  const node = document.querySelector(target);
  if (!rows.length) {
    node.innerHTML = '<div class="chart-empty">No recorded rejection reasons are available for this period.</div>';
    return;
  }
  const aggregated = new Map();
  rows.forEach(row => {
    const key = `${row.reason}||${row.category}`;
    aggregated.set(key, (aggregated.get(key) || 0) + (Number(row.count) || 0));
  });
  const reasonTotals = new Map();
  aggregated.forEach((count, key) => {
    const reason = key.split("||")[0];
    reasonTotals.set(reason, (reasonTotals.get(reason) || 0) + count);
  });
  const reasons = [...reasonTotals].sort((a, b) => b[1] - a[1]).slice(0, 20).map(item => item[0]);
  const categories = ["Scanner decision", "Path confirmation"];
  const colors = { "Scanner decision": "#333ed4", "Path confirmation": "#f76915" };
  const maximum = Math.max(1, ...reasons.map(reason => reasonTotals.get(reason) || 0));
  const width = 1000, rowHeight = 34, height = 38 + reasons.length * rowHeight;
  const pad = { l: 350, r: 58, t: 16, b: 22 };
  const plotWidth = width - pad.l - pad.r;
  const marks = reasons.map((reason, index) => {
    let cursor = pad.l;
    const bars = categories.map(category => {
      const count = aggregated.get(`${reason}||${category}`) || 0;
      const segmentWidth = count / maximum * plotWidth;
      const mark = count ? `<rect x="${cursor}" y="${pad.t+index*rowHeight}" width="${segmentWidth}" height="22" rx="2" fill="${colors[category]}"><title>${escapeText(reason)} · ${category}: ${number.format(count)}</title></rect>` : "";
      cursor += segmentWidth;
      return mark;
    }).join("");
    const total = reasonTotals.get(reason) || 0;
    return `<text x="${pad.l-10}" y="${pad.t+index*rowHeight+16}" text-anchor="end" font-size="11" fill="#667085">${escapeText(reason)}</text>${bars}<text x="${cursor+7}" y="${pad.t+index*rowHeight+16}" font-size="11" font-weight="700" fill="#172033">${number.format(total)}</text>`;
  }).join("");
  node.innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Recorded rejection reasons">${marks}</svg><div class="chart-legend"><span class="legend-key" style="--key:${colors["Scanner decision"]}">Scanner decision</span><span class="legend-key" style="--key:${colors["Path confirmation"]}">Path confirmation</span></div>`;
}

let selectedPercentilePeriod = "day";
function renderCandidatePercentiles(history) {
  const selected=history?.[selectedPercentilePeriod] || {rows:[]};
  table("#candidate-percentile-table", [
    ["DTE","dte"], ["Strategy","strategy",null,v=>String(v).replaceAll("_"," ")],
    ["Evaluation scope","evaluation_scope",null,v=>String(v || "EXECUTION_FINALIST").replaceAll("_"," ")],
    ["Observations","finalist_samples"], ["Return samples","return_samples"],
    ["P90 raw expected return","raw_return_p90",null,v=>value(v,percent)],
    ["P90 duration-adjusted return","duration_adjusted_return_p90",null,v=>value(v,percent)],
    ["P90 full-credit probability","full_credit_probability_p90",null,v=>value(v,percent)],
    ["Probability samples","probability_samples"], ["Reference samples","reference_probability_samples"],
    ["BS fallback samples","bs_probability_samples"],
  ], selected.rows || []);
  document.querySelectorAll("[data-percentile-period]").forEach(button=>{
    button.classList.toggle("is-active",button.dataset.percentilePeriod===selectedPercentilePeriod);
    button.onclick=()=>{selectedPercentilePeriod=button.dataset.percentilePeriod;renderCandidatePercentiles(history);};
  });
  document.querySelector("#candidate-percentile-window").textContent=selected.start_date ? `${selected.start_date} through ${selected.end_date} · ${selected.trading_days} trading day(s)` : "No persisted metrics available.";
}

let selectedFunnelPeriod = "day";
let selectedMarketOpportunitySnapshot = "__LATEST__";
let selectedPutBumpOpportunitySnapshot = "__LATEST__";
const marketSnapshotTimeFormatter = new Intl.DateTimeFormat("en-US", {
  hour: "numeric", minute: "2-digit", timeZone: "America/New_York",
});
function marketSnapshotTimeLabel(snapshot) {
  const stamp = Date.parse(snapshot?.scan_bucket || snapshot?.observed_at_et || "");
  return Number.isFinite(stamp) ? marketSnapshotTimeFormatter.format(new Date(stamp)) : "Time unavailable";
}
function renderMarketOpportunities(data, snapshotHistory = []) {
  const snapshotsByBucket = new Map();
  [data, ...(Array.isArray(snapshotHistory) ? snapshotHistory : [])].forEach(snapshot => {
    if(snapshot?.scan_bucket && !snapshotsByBucket.has(snapshot.scan_bucket)) snapshotsByBucket.set(snapshot.scan_bucket, snapshot);
  });
  const snapshots = [...snapshotsByBucket.values()];
  const latest = data?.scan_bucket ? data : (snapshots[0] || null);
  if(selectedMarketOpportunitySnapshot !== "__LATEST__" && !snapshotsByBucket.has(selectedMarketOpportunitySnapshot)) {
    selectedMarketOpportunitySnapshot = "__LATEST__";
  }
  const market = selectedMarketOpportunitySnapshot === "__LATEST__"
    ? (latest || {rows:[]})
    : (snapshotsByBucket.get(selectedMarketOpportunitySnapshot) || {rows:[]});
  const controls = document.querySelector('#market-opportunity-snapshot-controls');
  if(controls) {
    const options = latest ? [
      {key:"__LATEST__", label:`Latest · ${marketSnapshotTimeLabel(latest)}`},
      ...snapshots.filter(snapshot => snapshot.scan_bucket !== latest.scan_bucket).map(snapshot => ({
        key:snapshot.scan_bucket, label:marketSnapshotTimeLabel(snapshot),
      })),
    ] : [];
    controls.hidden = !options.length;
    controls.innerHTML = options.map(option => `<button type="button" data-market-snapshot="${escapeText(option.key)}">${escapeText(option.label)}</button>`).join("");
    controls.querySelectorAll("[data-market-snapshot]").forEach(button => {
      const active = button.dataset.marketSnapshot === selectedMarketOpportunitySnapshot;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
      button.onclick = () => {
        selectedMarketOpportunitySnapshot = button.dataset.marketSnapshot;
        renderMarketOpportunities(data, snapshotHistory);
      };
    });
  }
  const marketTable = document.querySelector('#market-opportunities-table');
  if(marketTable) table('#market-opportunities-table', [
    ['Paper program','paper_program_id'],['Confirmed rank','confirmed_rank'],['Analytical rank','market_rank'],['Strategy','strategy'],['DTE','target_dte'],['Expiration','expiration'],
    ['Expected net P&L','base_edge_dollars',null,v=>value(v,money)],
    ['Raw return','base_edge_return_on_planned_loss',null,v=>value(v,percent)],
    ['Duration-adjusted return','duration_adjusted_base_edge_return_on_planned_loss',null,v=>value(v,percent)],
    ['Combined score (P^1.5)','probability_weighted_duration_adjusted_return',null,v=>value(v,percent)],
    ['Full-credit probability','reference_full_credit_probability',null,v=>value(v,percent)],
    ['Modeled full-loss probability','physical_full_loss_probability',null,v=>value(v,percent)],
    ['Q−P','q_minus_p_probability_wedge',null,v=>value(v,percent)],
    ['Required reserve','capital_reserve',null,v=>value(v,money)],
    ['Entry hurdle','required_base_edge_return_on_planned_loss',null,v=>value(v,percent)],
    ['Entry status','entry_status'],['Entry blockers','entry_blocking_reasons',null,v=>(v||[]).join(', ')],
    ['Execution outcome','execution_outcome'],['Execution reason','execution_reason'],
  ], market.rows || []);
  const marketNote = document.querySelector('#market-opportunities-note');
  if(marketNote) marketNote.textContent = market.scan_bucket
    ? `Scan ${market.scan_bucket} · recorded ${market.observed_at_et}. ${(market.rows || []).length ? 'Confirmed rank is the post-confirmation combination-score order; analytical rank preserves the pre-confirmation market order. Both are independent of account capacity, and entry status is not an order approval.' : 'No independent market opportunities were saved for this scan.'}`
    : 'Awaiting the first independent market-opportunity scan; historical finalists are not relabeled.';
}

function renderPutBumpOpportunities(data, snapshotHistory = []) {
  const snapshotsByBucket = new Map();
  [data, ...(Array.isArray(snapshotHistory) ? snapshotHistory : [])].forEach(snapshot => {
    if(snapshot?.scan_bucket && !snapshotsByBucket.has(snapshot.scan_bucket)) snapshotsByBucket.set(snapshot.scan_bucket, snapshot);
  });
  const snapshots = [...snapshotsByBucket.values()];
  const latest = data?.scan_bucket ? data : (snapshots[0] || null);
  if(selectedPutBumpOpportunitySnapshot !== "__LATEST__" && !snapshotsByBucket.has(selectedPutBumpOpportunitySnapshot)) {
    selectedPutBumpOpportunitySnapshot = "__LATEST__";
  }
  const selected = selectedPutBumpOpportunitySnapshot === "__LATEST__"
    ? (latest || {rows:[]})
    : (snapshotsByBucket.get(selectedPutBumpOpportunitySnapshot) || {rows:[]});
  const controls = document.querySelector('#put-bump-opportunity-snapshot-controls');
  if(controls) {
    const options = latest ? [
      {key:"__LATEST__", label:`Latest · ${marketSnapshotTimeLabel(latest)}`},
      ...snapshots.filter(snapshot => snapshot.scan_bucket !== latest.scan_bucket).map(snapshot => ({
        key:snapshot.scan_bucket, label:marketSnapshotTimeLabel(snapshot),
      })),
    ] : [];
    controls.hidden = !options.length;
    controls.innerHTML = options.map(option => `<button type="button" data-put-bump-snapshot="${escapeText(option.key)}">${escapeText(option.label)}</button>`).join("");
    controls.querySelectorAll("[data-put-bump-snapshot]").forEach(button => {
      const active = button.dataset.putBumpSnapshot === selectedPutBumpOpportunitySnapshot;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
      button.onclick = () => {
        selectedPutBumpOpportunitySnapshot = button.dataset.putBumpSnapshot;
        renderPutBumpOpportunities(data, snapshotHistory);
      };
    });
  }
  table('#put-bump-opportunities-table', [
    ['DTE','target_dte'], ['Expiration','expiration'],
    ['Search status','search_status'], ['Result / rejection reason','rejection_reason'],
    ['Detected bump','bump_level',null,v=>value(v,number)],
    ['Bump location','bump_return',null,v=>value(v,percent)],
    ['Short put','short_put',null,v=>value(v,number)],
    ['Long put','long_put',null,v=>value(v,number)],
    ['Wing width','protective_wing_width',null,v=>v===null||v===undefined?'—':`${Number(v).toFixed(0)} pts`],
    ['Short delta','signed_short_delta',null,v=>v===null||v===undefined?'—':Number(v).toFixed(4)],
    ['Gross credit','gross_credit',null,v=>v===null||v===undefined?'—':`${Number(v).toFixed(2)} pts`],
    ['Expected net P&L','base_edge_dollars',null,v=>value(v,money)],
    ['Return / reserve','base_edge_return_on_reserve',null,v=>value(v,percent)],
    ['Required return','minimum_edge_return_on_reserve',null,v=>value(v,percent)],
    ['Full-credit probability','full_credit_probability',null,v=>value(v,percent)],
    ['Modeled full-loss probability','physical_full_loss_probability',null,v=>value(v,percent)],
    ['Q−P','q_minus_p_probability_wedge',null,v=>value(v,percent)],
    ['Matching 20–50 point wings','matching_protective_wing_candidate_count'],
  ], selected.rows || []);
  const note = document.querySelector('#put-bump-opportunities-note');
  if(note) note.textContent = selected.scan_bucket
    ? `Scan ${selected.scan_bucket} · recorded ${selected.observed_at_et}. Every enabled DTE remains visible even when no bump candidate advanced.`
    : 'Awaiting the first persisted put-bump search result; the next completed scanner cycle will populate this table.';
}

function renderFunnelHistory(history) {
  const selected = history?.[selectedFunnelPeriod] || { funnel: [], rejections: [] };
  funnelHeatmap("#funnel-history-chart", selected.funnel || []);
  rejectionBarChart("#rejection-history-chart", selected.rejections || []);
  const hasUnattributed = (selected.funnel || []).some(row => row.detail_status === "HISTORICAL_DETAIL_UNAVAILABLE");
  document.querySelector("#funnel-history-note").textContent = hasUnattributed
    ? "Unattributed cells preserve totals from older aggregate-only scans. New scans persist exact strategy/DTE detail at every funnel stage."
    : "All displayed funnel observations include strategy and DTE attribution.";
  document.querySelectorAll("[data-funnel-period]").forEach(button => {
    const active = button.dataset.funnelPeriod === selectedFunnelPeriod;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
    button.onclick = () => {
      selectedFunnelPeriod = button.dataset.funnelPeriod;
      renderFunnelHistory(history);


    };
  });
}

async function fetchSnapshot(url, source) {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(`${source} ${response.status}`);
  return { data: await response.json(), source };
}

function selectNewestSnapshot(candidates) {
  return [...candidates].sort((left, right) => {
    const leftTime = Date.parse(left.data?.publication?.published_at_et || "") || 0;
    const rightTime = Date.parse(right.data?.publication?.published_at_et || "") || 0;
    if (leftTime !== rightTime) return rightTime - leftTime;
    const leftFinal = left.data?.publication?.status === "FINAL_AFTER_CLOSE" ? 1 : 0;
    const rightFinal = right.data?.publication?.status === "FINAL_AFTER_CLOSE" ? 1 : 0;
    return rightFinal - leftFinal;
  })[0];
}

async function retrieveSnapshot() {
  const version = Date.now();
  const results = await Promise.allSettled([
    fetchSnapshot(`${liveFeedUrl}?v=${version}`, "Live five-minute feed"),
    fetchSnapshot(`data/latest.json?v=${version}`, "After-close snapshot"),
  ]);
  const candidates = results.filter(result => result.status === "fulfilled").map(result => result.value);
  if (!candidates.length) {
    const errors = results.map(result => result.reason?.message || "unknown error").join("; ");
    throw new Error(`Snapshot requests failed (${errors})`);
  }
  return selectNewestSnapshot(candidates);
}

async function retrieveHistoricalSnapshot(tradeDate) {
  const name = `snapshot-${tradeDate}.json`;
  const version = Date.now();
  try {
    return await fetchSnapshot(
      `${historicalFeedBaseUrl}/${name}?v=${version}`,
      `Google Storage archive for ${tradeDate}`,
    );
  } catch (storageError) {
    try {
      return await fetchSnapshot(
        `data/${name}?v=${version}`,
        `Static archive for ${tradeDate}`,
      );
    } catch (staticError) {
      throw new Error(
        `No archived snapshot is available for ${tradeDate} (${storageError.message}; ${staticError.message})`,
      );
    }
  }
}

function updateRefreshButton() {
  const button = document.querySelector("#refresh-feed");
  button.disabled = refreshInFlight;
  button.textContent = refreshInFlight ? "Refreshing…" : "Refresh P&L";
}

let selectedVix1dHistoryDays = 1;
function renderEstimatedMarketVariables(model) {
  const data = model || {};
  const meanReversion = data.realized_volatility_mean_reversion || {};
  const decimal = (input, digits = 5) => {
    const numberValue = Number(input);
    return Number.isFinite(numberValue) ? numberValue.toFixed(digits) : "—";
  };
  const sessionCount = input => Number.isFinite(Number(input))
    ? `${Math.trunc(Number(input))} sessions` : "—";
  const interval = Number.isFinite(Number(data.rho_lower_90)) && Number.isFinite(Number(data.rho_upper_90))
    ? `[${decimal(data.rho_lower_90)}, ${decimal(data.rho_upper_90)}]` : "—";
  metrics("#estimated-market-variable-metrics", [
    ["Daily rho", decimal(data.rho_daily), "", "Estimated day-to-day autocorrelation of the discount residual after separating the VIX-regime effect."],
    ["Rho 90% interval", interval, "", "The central 90% uncertainty interval around the estimated daily rho."],
    ["Rho half-life", Number.isFinite(Number(data.rho_half_life_sessions)) ? `${Number(data.rho_half_life_sessions).toFixed(1)} sessions` : "—", "", "The estimated trading sessions required for half of a discount-state shock to decay."],
    ["Long-run discount center", decimal(data.long_run_discount_center), "", "The exponentially weighted long-run ratio of physical volatility to horizon-matched VIX-family volatility."],
    ["Uncapped long-run center", decimal(data.long_run_discount_center_uncapped), "", "The data-estimated long-run discount center before the configured policy cap is applied."],
    ["Latest log-variance state", decimal(data.latest_state_log_variance), "", "The latest persistent deviation from the long-run discount center expressed in log-variance units."],
    ["Integrated-RV history", sessionCount(data.available_observed_session_count), "", "The completed trading sessions with usable five-minute integrated realized variance supporting the discount model."],
    ["Prior initialization", sessionCount(data.prior_padding_session_count), "", "The unobserved lookback slots initialized at the configured prior while the historical sample matures."],
    ["VIX regime center", Number.isFinite(Number(data.vix_regime?.vix_center)) ? (100 * Number(data.vix_regime.vix_center)).toFixed(2) : "—", "", "The robust reference VIX level used to distinguish relatively high- and low-volatility regimes."],
    ["Active VIX regime slope", decimal(data.vix_regime?.posterior_log_variance_slope), "", "The evidence-gated change in physical log variance for a one-unit robust VIX regime move; it remains zero until the sample and significance requirements pass."],
    ["VIX regime activation", Number.isFinite(Number(data.vix_regime?.activation_weight)) ? `${(100 * Number(data.vix_regime.activation_weight)).toFixed(1)}%` : "—", "", "The fraction of the already-shrunk research slope allowed into the active forecast after the effective-sample and weighted t-statistic gates."],
    ["RV long-run level", Number.isFinite(Number(meanReversion.long_run_annualized_volatility)) ? `${(100 * Number(meanReversion.long_run_annualized_volatility)).toFixed(2)}%` : "—", "", "The mean-reverting long-run annualized level estimated from completed-session realized variance."],
    ["Latest RV level", Number.isFinite(Number(meanReversion.latest_annualized_volatility)) ? `${(100 * Number(meanReversion.latest_annualized_volatility)).toFixed(2)}%` : "—", "", "The latest completed session’s five-minute integrated realized variance expressed as annualized volatility."],
    ["RV level persistence", decimal(meanReversion.persistence_per_clock_unit), "", "The fitted persistence of realized-variance deviations for each unit of the nonlinear variance clock."],
    ["Active beta anchor", decimal(meanReversion.beta), "", "The pooled anchor for the decision-authoritative clock-component weights from the strict rolling-origin current-model replay."],
    ["Mixed-history pooled shadow", decimal(meanReversion.pooled_shadow_beta), "", "The mixed-generation pooled calibration retained without decision authority for comparison."],
    ["MR effective history", Number.isFinite(Number(meanReversion.effective_observation_count)) ? `${Number(meanReversion.effective_observation_count).toFixed(1)} sessions` : "—", "", "The recency-weighted effective number of completed sessions supporting the mean-reversion level estimate."],
  ]);
  const terminalStats = data.terminal_observation_statistics || {};
  const integrated = terminalStats.integrated_realized_variance || {};
  const displacement = terminalStats.terminal_squared_displacement || {};
  const fullCredit = terminalStats.full_credit_probability_calibration || {};
  const scaleInterval = row => Number.isFinite(Number(row.lower_90_scale_multiplier)) && Number.isFinite(Number(row.upper_90_scale_multiplier))
    ? `[${Number(row.lower_90_scale_multiplier).toFixed(3)}, ${Number(row.upper_90_scale_multiplier).toFixed(3)}]` : "—";
  const authority = input => String(input || "—").replaceAll("_", " ");
  const terminalRows = [
    {method:"Integrated path variance", authority:authority(integrated.authority), observations:integrated.observations, variance_ratio:integrated.observed_variance_ratio, scale:integrated.posterior_scale_multiplier, interval:scaleInterval(integrated)},
    {method:"Terminal squared displacement", authority:authority(displacement.authority), observations:displacement.observations, variance_ratio:displacement.observed_variance_ratio, scale:displacement.posterior_scale_multiplier, interval:scaleInterval(displacement)},
    {method:"Full-credit terminal calibration", authority:authority(fullCredit.authority), observations:fullCredit.observations, forecast_probability:fullCredit.mean_forecast_full_credit_probability, realized_probability:fullCredit.realized_full_credit_rate, gap:fullCredit.calibration_gap_percentage_points, brier:fullCredit.brier_score},
  ];
  table("#terminal-observation-statistics", [
    ["Method", "method"], ["Authority", "authority"], ["Observations", "observations"],
    ["Observed / forecast variance", "variance_ratio", null, v => Number.isFinite(Number(v)) ? Number(v).toFixed(3) : "—"],
    ["Posterior scale", "scale", null, v => Number.isFinite(Number(v)) ? Number(v).toFixed(3) : "—"],
    ["90% scale interval", "interval"],
    ["Forecast full-credit", "forecast_probability", null, v => value(v, percent)],
    ["Realized full-credit", "realized_probability", null, v => value(v, percent)],
    ["Calibration gap", "gap", null, v => Number.isFinite(Number(v)) ? `${Number(v) >= 0 ? "+" : ""}${Number(v).toFixed(2)} pp` : "—"],
    ["Brier score", "brier", null, v => Number.isFinite(Number(v)) ? Number(v).toFixed(3) : "—"],
  ], terminalRows);
  const historical = fullCredit.all_historical_policies || {};
  const terminalNote = document.querySelector("#terminal-observation-note");
  if (terminalNote) terminalNote.textContent = Number(historical.observations) > 0
    ? `Current-model full-credit evidence is preliminary. All stored probability policies: ${historical.observations} outcomes, ${value(historical.mean_forecast_full_credit_probability, percent)} mean forecast, ${value(historical.realized_full_credit_rate, percent)} realized, ${Number(historical.calibration_gap_percentage_points) >= 0 ? "+" : ""}${Number(historical.calibration_gap_percentage_points).toFixed(2)} pp gap, Brier ${Number(historical.brier_score).toFixed(3)}. A variance ratio below 1 means realized variation was below the horizon-matched VIX clock forecast.`
    : "Full-credit calibration requires expiration settlements with saved entry probabilities and valid short strikes.";
  table("#discount-surface-current", [
    ["DTE", "target_dte"],
    ["Expiration", "expiration", null, shortDate],
    ["Active discount", "active_discount", null, value => decimal(value)],
    ["DTE center", "dte_center_discount", null, value => decimal(value)],
    ["Upper 90%", "upper_90_discount", null, value => decimal(value)],
    ["Relative time profile", "relative_time_profile", null, value => decimal(value)],
    ["Horizon persistence", "average_horizon_persistence", null, value => decimal(value)],
    ["SPXW/VIX beta", "spxw_vix_information_beta", null, value => decimal(value, 4)],
    ["SPXW/VIX log-var gap", "spxw_vix_log_variance_disagreement", null, value => decimal(value, 4)],
    ["Expiration clusters", "clustered_expirations", null, value => Number.isFinite(Number(value)) ? Math.trunc(Number(value)) : "—"],
    ["Effective clusters", "effective_clustered_expirations", null, value => Number.isFinite(Number(value)) ? Number(value).toFixed(1) : "—"],
    ["Observed (ET)", "observed_at_et", null, shortTime],
  ], data.current_by_dte || []);
  const dteScaleModels = data.dte_scale_calibration?.models || {};
  const dteScaleRows = Object.entries(dteScaleModels)
    .sort(([left], [right]) => Number(left) - Number(right))
    .map(([dte, model]) => ({
      dte: Number(dte),
      status: model.status,
      scans: model.scan_count,
      expirations: model.cluster_count,
      effective_expirations: model.effective_cluster_count,
      center: model.dte_center_discount,
      information_beta: model.surface_information_beta,
      baseline_qlike: model.metrics?.baseline?.qlike,
      adjusted_qlike: model.metrics?.adjusted?.qlike,
      baseline_bias: model.metrics?.baseline?.log_variance_bias,
      adjusted_bias: model.metrics?.adjusted?.log_variance_bias,
      baseline_sigma_rmse: model.metrics?.baseline?.horizon_sigma_rmse,
      adjusted_sigma_rmse: model.metrics?.adjusted?.horizon_sigma_rmse,
      adjusted_sigma_correlation: model.metrics?.adjusted?.horizon_sigma_correlation,
    }));
  table("#dte-scale-calibration", [
    ["DTE", "dte", null, input => Number.isFinite(Number(input)) ? Math.trunc(Number(input)) : "—"],
    ["Status", "status", null, input => String(input || "—").replaceAll("_", " ")],
    ["Scans", "scans"],
    ["Expirations", "expirations"],
    ["Effective expirations", "effective_expirations", null, input => Number.isFinite(Number(input)) ? Number(input).toFixed(1) : "—"],
    ["DTE center", "center", null, input => decimal(input)],
    ["SPXW/VIX beta", "information_beta", null, input => decimal(input, 4)],
    ["Baseline QLIKE", "baseline_qlike", null, input => decimal(input, 4)],
    ["Adjusted QLIKE", "adjusted_qlike", null, input => decimal(input, 4)],
    ["Baseline log-var bias", "baseline_bias", null, input => decimal(input, 4)],
    ["Adjusted log-var bias", "adjusted_bias", null, input => decimal(input, 4)],
    ["Baseline horizon-σ RMSE", "baseline_sigma_rmse", null, input => decimal(input, 5)],
    ["Adjusted horizon-σ RMSE", "adjusted_sigma_rmse", null, input => decimal(input, 5)],
    ["Adjusted horizon-σ correlation", "adjusted_sigma_correlation", null, input => decimal(input, 3)],
  ], dteScaleRows, {emptyMessage: "Clustered nonzero-DTE calibration is not available yet."});
  const timeColumns = (data.surface_time_columns || []).filter(column => column?.key);
  const matrixColumns = [
    ["DTE", "target_dte", null, value => Number.isFinite(Number(value)) ? `${Number(value)} DTE` : "—"],
    ...timeColumns.map(column => [
      String(column.label || column.key), String(column.key), null,
      value => decimal(value),
    ]),
  ];
  table(
    "#discount-surface-matrix",
    matrixColumns,
    data.surface_matrix || [],
    {emptyMessage: "No intraday discount history is available."},
  );
  const activeComponentBetas = meanReversion.component_betas || {};
  const shadowComponentBetas = meanReversion.calibrated_component_shadow_betas || {};
  const componentBetas = Object.keys(activeComponentBetas).length ? activeComponentBetas : shadowComponentBetas;
  const componentBetasAreShadow = !Object.keys(activeComponentBetas).length && Object.keys(shadowComponentBetas).length;
  const clockComponentLabels = {
    REMAINING_RTH: "REMAINING RTH (REGULAR TRADING HOURS)",
    FUTURE_RTH: "FUTURE RTH (REGULAR TRADING HOURS)",
    OVERNIGHT: "OVERNIGHT",
    WEEKEND_HOLIDAY: "WEEKEND OR HOLIDAY",
  };
  const clockComponentDescriptions = {
    REMAINING_RTH: "The current session's remaining regular trading hours.",
    FUTURE_RTH: "Regular trading hours in later sessions before settlement.",
    OVERNIGHT: "Ordinary close-to-next-open intervals.",
    WEEKEND_HOLIDAY: "Extended closed-market intervals across weekends or holidays.",
  };
  const betaRows = Object.entries(componentBetas).map(([name, beta]) => ({
    component: clockComponentLabels[name] || String(name).replaceAll("_", " "),
    meaning: clockComponentDescriptions[name] || "",
    beta,
  }));
  const eventBeta = componentBetasAreShadow
    ? meanReversion.calibrated_component_shadow_event_logit_adjustment
    : meanReversion.event_logit_adjustment;
  if (Number.isFinite(Number(eventBeta))) betaRows.push({
    component: "SCHEDULED EVENT LOGIT ADJUSTMENT",
    meaning: "Adjusts component betas when a scheduled event is active.",
    beta: eventBeta,
  });
  table("#clock-component-beta-table", [
    ["Clock component", "component"],
    ["Meaning", "meaning"],
    [componentBetasAreShadow ? "Shadow beta" : "Active beta", "beta", null, value => decimal(value)],
  ], betaRows, {emptyMessage: "Clock-component calibration is not yet available."});
  table("#physical-model-comparison-table", [
    ["Model", "model"], ["Authority", "authority"],
    ["Tail status", "max_loss_calibration_status"],
    ["Candidate-tail observations", "max_loss_observation_count"],
    ["Unmatched forecast horizons", "max_loss_unmatched_forecast_count"],
    ["Excluded matched candidates", "max_loss_excluded_candidate_count"],
    ["Max-loss events", "max_loss_event_count"],
    ["Pred. max-loss", "forecast_max_loss_probability", null, value => Number.isFinite(Number(value)) ? `${(100 * Number(value)).toFixed(2)}%` : "—"],
    ["Observed max-loss", "observed_max_loss_rate", null, value => Number.isFinite(Number(value)) ? `${(100 * Number(value)).toFixed(2)}%` : "—"],
    ["Max-loss bias", "max_loss_probability_bias", null, value => Number.isFinite(Number(value)) ? `${Number(value) >= 0 ? "+" : ""}${(100 * Number(value)).toFixed(2)} pp` : "—"],
    ["Max-loss Brier", "max_loss_brier_score", null, value => Number.isFinite(Number(value)) ? Number(value).toFixed(4) : "—"],
    ["Outcomes", "outcome_count"],
    ["Effective outcomes", "effective_outcome_count", null, value => Number.isFinite(Number(value)) ? Number(value).toFixed(1) : "—"],
    ["Log-var MAE", "log_variance_mae", null, value => Number.isFinite(Number(value)) ? Number(value).toFixed(4) : "—"],
    ["Log-var RMSE", "log_variance_rmse", null, value => Number.isFinite(Number(value)) ? Number(value).toFixed(4) : "—"],
    ["Log-var bias", "log_variance_bias", null, value => Number.isFinite(Number(value)) ? Number(value).toFixed(4) : "—"],
    ["QLIKE", "qlike", null, value => Number.isFinite(Number(value)) ? Number(value).toFixed(6) : "—"],
    ["Forecast/realized vol", "geometric_volatility_ratio", null, value => Number.isFinite(Number(value)) ? Number(value).toFixed(3) : "—"],
    ["Underforecast fraction", "weighted_underforecast_fraction", null, value => Number.isFinite(Number(value)) ? `${(100 * Number(value)).toFixed(1)}%` : "—"],
  ], meanReversion.model_comparison_statistics || [], {
    emptyMessage: "Physical-model comparison statistics are not yet available.",
  });
  const validation = data.vix1d_forecast_validation || {};
  const allVixHistory = (validation.history || []).filter(row =>
    Number.isFinite(Date.parse(row?.observed_at_et || ""))
  );
  const forecastDates = [...new Set(allVixHistory.map(row => row.observed_at_et.slice(0, 10)))].sort();
  const displayedVix1dHistoryDays = selectedVix1dHistoryDays + 1;
  const selectedForecastDates = new Set(forecastDates.slice(-displayedVix1dHistoryDays));
  const vixHistory = allVixHistory.filter(row =>
    selectedForecastDates.has(row.observed_at_et.slice(0, 10))
  );
  const vixRegimeShading = {
    rows: vixHistory,
    x: "observed_at_et",
    field: "vix_regime",
    opacity: 0.04,
    colors: {Low: "#5B8FF9", Average: "#2FA236", High: "#F4A6B8", Unavailable: "#98A2B3"},
  };
  lineChart("#vix1d-discount-chart", [
    {rows: vixHistory, x: "observed_at_et", y: "vix1d_percent", label: "VIX1D", color: "#333ED4"},
    {rows: vixHistory, x: "observed_at_et", y: "discounted_vix1d_percent", label: "Discount-only VIX1D", color: "#98A2B3", dash: "6 4"},
    {rows: vixHistory, x: "observed_at_et", y: "active_physical_vix1d_percent", label: "Active physical one-session", color: "#2FA236"},
    {rows: vixHistory, x: "observed_at_et", y: "realized_vix1d_percent", label: "Forward realized SPX volatility", color: "#F76915"},
  ], {label: "One-session VIX1D diagnostic", height: 320, compressTimeGaps: true, sessionDateAxis: true, regimeShading: vixRegimeShading});
  const settlementHorizons = data.settlement_horizon_forecast_validation?.horizons || {};
  [0, 1, 2, 3, 7].forEach(targetDte => {
    const horizon = settlementHorizons[String(targetDte)] || {};
    const allRows = (horizon.history || []).filter(row =>
      Number.isFinite(Date.parse(row?.observed_at_et || ""))
    );
    const dates = [...new Set(allRows.map(row => row.observed_at_et.slice(0, 10)))].sort();
    const completedPeriod = horizon.periods?.[String(selectedVix1dHistoryDays)] || {};
    const completedStart = completedPeriod.start_date || null;
    const selectedDates = new Set(
      completedStart
        ? dates.filter(date => date >= completedStart)
        : dates.slice(-displayedVix1dHistoryDays)
    );
    const rows = allRows.filter(row => selectedDates.has(row.observed_at_et.slice(0, 10))).map(row => ({
      ...row,
      display_spxw_q_sigma: Number.isFinite(Number(row.spxw_surface_risk_neutral_horizon_sigma_percent)) ? Number(row.spxw_surface_risk_neutral_horizon_sigma_percent) : row.risk_neutral_volatility_percent,
      display_physical_sigma: Number.isFinite(Number(row.physical_horizon_sigma_percent)) ? Number(row.physical_horizon_sigma_percent) : row.physical_forecast_volatility_percent,
      display_realized_sigma: Number.isFinite(Number(row.realized_horizon_sigma_percent)) ? Number(row.realized_horizon_sigma_percent) : row.realized_horizon_volatility_percent,
    }));
    const selector = `#vix-${targetDte}dte-settlement-chart`;
    lineChart(selector, [
      {rows, x: "observed_at_et", y: "display_spxw_q_sigma", label: "SPXW-surface Q horizon σ", color: "#333ED4"},
      {rows, x: "observed_at_et", y: "display_physical_sigma", label: "Active physical horizon σ", color: "#2FA236"},
      {rows, x: "observed_at_et", y: "display_realized_sigma", label: "Realized horizon σ", color: "#F76915"},
      {rows, x: "observed_at_et", y: "provisional_physical_variance_consumed_percent", label: "Physical variance consumed", color: "#98A2B3", dash: "7 5", axis: "right"},
    ], {
      label: `${targetDte}DTE exact-settlement horizon-sigma validation`,
      height: 320,
      compressTimeGaps: true,
      sessionDateAxis: true,
      rightTickStep: 25,
      rightIncludeZero: true,
      rightTickSuffix: "%",
      regimeShading: {
        ...vixRegimeShading,
        rows,
      },
    });
    const note = document.querySelector(`#vix-${targetDte}dte-settlement-note`);
    if (note) {
      const matured = (horizon.history || []).filter(row => row.outcome_status === "VALID").length;
      const provisional = (horizon.history || []).filter(row => row.provisional_status === "VALID" && row.outcome_status !== "VALID").length;
      note.textContent = `Exact observation-to-${targetDte}DTE SPXW settlement horizon. The primary left-axis unit is cumulative horizon σ; annualized-equivalent values are secondary. ${matured} matured forecast observation(s) have final five-minute realized outcomes; ${provisional} current-session pending observation(s) show physical variance consumed on the dashed gray right-axis line. A value of 100% means realized variance so far equals the complete active physical variance budget. Consumption values do not enter completed accuracy statistics.`;
    }
  });
  const periodKey = String(selectedVix1dHistoryDays);
  const periodLabel = period => `${period?.start_date || "unavailable"} to ${period?.end_date || "unavailable"}`;
  const validationRows = [];
  [0, 1, 2, 3, 7].forEach(targetDte => {
    const horizonPeriod = settlementHorizons[String(targetDte)]?.periods?.[periodKey] || {};
    [
      ["Risk-neutral horizon volatility", "risk_neutral"],
      ["Active physical forecast", "physical"],
    ].forEach(([forecast, key]) => validationRows.push({
      horizon: `${targetDte}DTE`,
      forecast,
      completed_sessions: horizonPeriod.completed_sessions || 0,
      period: periodLabel(horizonPeriod),
      scale: horizonPeriod.metric_scale || "LEGACY_ANNUALIZED_VOLATILITY_PERCENT",
      ...(horizonPeriod[key] || {}),
    }));
  });
  table("#vix1d-validation-metrics", [
    ["Horizon", "horizon"],
    ["Forecast", "forecast"],
    ["Completed sessions", "completed_sessions"],
    ["Period", "period"],
    ["Scale", "scale"],
    ["MAE", "mae", null, v => Number.isFinite(Number(v)) ? `${Number(v).toFixed(3)} pts` : "—"],
    ["RMSE", "rmse", null, v => Number.isFinite(Number(v)) ? `${Number(v).toFixed(3)} pts` : "—"],
    ["Bias", "bias", null, v => Number.isFinite(Number(v)) ? `${Number(v).toFixed(3)} pts` : "—"],
    ["Forecast correlation", "forecast_correlation", null, v => Number.isFinite(Number(v)) ? Number(v).toFixed(3) : "—"],
    ["Observations", "observations"],
  ], validationRows);
  const validationNote = document.querySelector("#vix1d-validation-note");
  if(validationNote) validationNote.textContent = `Each row uses up to the selected ${selectedVix1dHistoryDays} most recent completed forecast session(s) for its exact settlement horizon. Bias is forecast minus realized volatility; positive values indicate overprediction. The one-session VIX1D diagnostic above is intentionally excluded from the DTE table.`;
  document.querySelectorAll("[data-vix1d-window]").forEach(button => {
    const active = Number(button.dataset.vix1dWindow) === selectedVix1dHistoryDays;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
    button.onclick = () => {
      selectedVix1dHistoryDays = Number(button.dataset.vix1dWindow) || 1;
      renderEstimatedMarketVariables(data);
    };
  });
  const note = document.querySelector("#estimated-market-variable-note");
  const status = String(data.status || "UNAVAILABLE").replaceAll("_", " ");
  note.textContent = `Status: ${status} · session ${data.session_date || "unavailable"} · model source: ${String(data.model_source || "unavailable").replaceAll("_", " ")} · latest calibration observation: ${data.latest_calibration_observation_date || "unavailable"} · level mean reversion: ${String(meanReversion.status || "not calibrated").replaceAll("_", " ")}. Active calibration uses exact-horizon five-minute integrated SPX variance. Each nonzero DTE has a separate scale center; every scan is retained, scans for one session/expiration sum to one unit of evidence, and uncertainty is clustered by option expiration. Valid SPXW/VIX-family variance disagreement supplies a shrunk information adjustment. The central posterior controls expected liability and entry decisions, while its upper 90% variance feeds adverse stress. Terminal displacement is shadow-only. These are saved operational values already used by the model; this display does not recalculate or interpolate missing scan values.`;
}

async function load({ historicalDate = null } = {}) {
  const retrieved = historicalDate
    ? await retrieveHistoricalSnapshot(historicalDate)
    : await retrieveSnapshot();
  const data = retrieved.data;
  const publicationAt=Date.parse(data.publication?.published_at_et || '');
  if(!Number.isFinite(publicationAt))throw new Error('Snapshot publication timestamp is invalid');
  if(!historicalDate && publicationAt<lastRenderedPublicationAt)return lastRenderedPublicationAt;

  const pub = data.publication, daily = data.daily, ledger = data.ledger, funnel = daily.funnel, summary = ledger.summary;
  renderDistributionComparison(data.distribution_comparison);
  renderEstimatedMarketVariables(data.estimated_market_variables);
  renderCandidatePercentiles(data.daily.candidate_percentiles);
  const pnlSummary = daily.pnl_summary || {};
  const exitActivity = daily.exit_activity || {};
  const badge = document.querySelector("#status-badge");
  const marketDataStatus = pub.market_data_status || (pub.status === "PRELIMINARY_SESSION_ACTIVE" ? "MARKET_OPEN" : "MARKET_CLOSED");
  badge.textContent = marketDataStatus.replaceAll("_", " ");
  badge.classList.remove("badge--final", "badge--preliminary");
  badge.classList.add(marketDataStatus === "MARKET_CLOSED" ? "badge--final" : "badge--preliminary");
  const readiness = daily.system_readiness || { status: "PENDING" };
  const readinessBadge = document.querySelector("#readiness-badge");
  const readinessDetail = document.querySelector("#readiness-detail");
  readinessBadge.classList.remove("badge--ready", "badge--failed", "badge--pending");
  if (readiness.status === "READY") {
    readinessBadge.textContent = "SYSTEM READY";
    readinessBadge.classList.add("badge--ready");
    readinessDetail.textContent = `Premarket readiness check passed · ${value(readiness.passed_checks)}/${value(readiness.total_checks)} checks · ${shortTime(readiness.checked_at_et)} ET`;
  } else if (readiness.status === "NOT_READY") {
    readinessBadge.textContent = "READINESS FAILED";
    readinessBadge.classList.add("badge--failed");
    readinessDetail.textContent = `Premarket readiness check failed · ${value(readiness.failed_checks)} of ${value(readiness.total_checks)} checks failed · ${shortTime(readiness.checked_at_et)} ET`;
  } else {
    readinessBadge.textContent = "CHECK PENDING";
    readinessBadge.classList.add("badge--pending");
    readinessDetail.textContent = "Today’s premarket readiness result is not yet available.";
  }
  document.querySelector("#as-of").textContent = `Trading date ${pub.trade_date} · published ${shortTime(pub.published_at_et)} ET`;
  document.querySelector("#footer-date").textContent = `Snapshot ${pub.trade_date}`;
  document.querySelector("#feed-status").textContent = historicalDate
    ? `Source: ${retrieved.source} · historical snapshots do not refresh automatically`
    : `Source: ${retrieved.source} · refreshes automatically every five minutes after a 90-second publication allowance`;
  const warning = document.querySelector("#data-warning");
  if (historicalDate) {
    warning.classList.remove("hidden");
    warning.textContent = `Historical view — displaying the saved ${pub.trade_date} research snapshot. Values are not live market data.`;
  } else if (marketDataStatus === "MARKET_CLOSED") {
    warning.classList.remove("hidden");
    warning.textContent = `Market Closed — retaining Daily P&L for ${pub.trade_date} until the next regular trading session opens. Values are not live market data.`;
  } else if (pub.status !== "FINAL_AFTER_CLOSE") {
    warning.classList.remove("hidden");
    warning.textContent = "This snapshot was generated during the trading session and remains preliminary. The scheduled after-close publication will replace it.";
  } else {
    warning.classList.add("hidden");
    warning.textContent = "";
  }
  const tradingStatus = daily.trading_status_and_alerts || {};
  const statusSummary = document.querySelector("#trading-status-summary");
  statusSummary.innerHTML = `<span class="alert-label">${tradingStatus.session_status?.replaceAll("_", " ") || "STATUS UNAVAILABLE"}</span><p>${tradingStatus.session_message || "Trading status is unavailable in this snapshot."}</p>`;
  const todayStatusSummary = document.querySelector("#today-trading-status-summary");
  if (todayStatusSummary) todayStatusSummary.innerHTML = statusSummary.innerHTML;
  const coverage = document.querySelector("#calendar-coverage");
  const coverageWindow = tradingStatus.calendar_as_of_date && tradingStatus.calendar_window_end_date
    ? `${tradingStatus.calendar_as_of_date} through ${tradingStatus.calendar_window_end_date}` : "unavailable";
  coverage.textContent = tradingStatus.calendar_coverage_complete
    ? `Economic calendar window: ${coverageWindow}. Reviewed ${tradingStatus.calendar_reviewed_on || "—"}; freshness valid through ${tradingStatus.calendar_fresh_until || tradingStatus.calendar_valid_through || "—"}; event coverage through ${tradingStatus.calendar_coverage_end || "—"}.`
    : `Economic calendar coverage is incomplete for the seven-day window (${coverageWindow}).`;
  table("#calendar-alerts", [
    ["Date (ET)", "date"], ["Flag", "flag"], ["Event", "event"],
  ], tradingStatus.calendar_flags || []);
  const activeAlerts = (tradingStatus.alerts || []).filter(row => row.state === "ACTIVE");
  const criticalAlerts = activeAlerts.filter(row => String(row.severity || "").toUpperCase() === "CRITICAL");
  const todayActiveAlertSummary = document.querySelector("#today-active-alert-summary");
  if (todayActiveAlertSummary) {
    todayActiveAlertSummary.textContent = activeAlerts.length
      ? `${activeAlerts.length} active condition${activeAlerts.length === 1 ? "" : "s"}: ${activeAlerts.map(row => row.title || "Unspecified condition").join("; ")}.`
      : "No active trading or operational conditions.";
  }
  const criticalBanner = document.querySelector("#critical-alert-banner");
  const criticalText = document.querySelector("#critical-alert-text");
  if (criticalAlerts.length) {
    const alertTitles = criticalAlerts.map(row => row.title || "Critical trading condition");
    const countLabel = `${criticalAlerts.length} active critical alert${criticalAlerts.length === 1 ? "" : "s"}`;
    criticalText.textContent = `${countLabel}: ${alertTitles.join("; ")}. View details.`;
    criticalBanner.classList.remove("hidden");
  } else {
    criticalText.textContent = "";
    criticalBanner.classList.add("hidden");
  }
  const recoveredAlerts = (tradingStatus.alerts || []).filter(row => row.state === "RESOLVED" && row.recovery_confirmed === true);
  const informationalAlerts = (tradingStatus.alerts || []).filter(row => row.state === "RESOLVED" && row.recovery_confirmed !== true);
  const alertColumns = [
    ["Severity", "severity"], ["Category", "category"], ["Alert", "title"],
    ["Details", "details"], ["First observed (ET)", "first_seen_at_et", null, shortTime],
    ["Last affected (ET)", "last_seen_at_et", null, shortTime],
  ];
  table("#active-alerts", alertColumns, activeAlerts, { compactEmpty: true, emptyMessage: "None" });
  table("#recovered-alerts", alertColumns, recoveredAlerts, { compactEmpty: true, emptyMessage: "None" });
  table("#informational-alerts", alertColumns, informationalAlerts, { compactEmpty: true, emptyMessage: "None" });
  renderUnsuccessfulEntries(data.daily.unsuccessful_entry_attempts || []);
  summaryMetrics("#pnl-metrics", [
    ["Daily P&L", value(pnlSummary.daily_ledger_pnl, money), pnlClass(pnlSummary.daily_ledger_pnl)],
    ["Unrealized P&L", value(pnlSummary.unrealized_pnl, money), pnlClass(pnlSummary.unrealized_pnl)],
    ["Realized P&L on exits", value(exitActivity.realized_pnl, money), pnlClass(exitActivity.realized_pnl)],
  ]);
  const spxReference = daily.spx_reference || {};
  spxReferenceMetrics("#spx-reference-metrics", [
    {label: "Prior close", display: value(spxReference.prior_close_spx)},
    {label: "Open", display: value(spxReference.open_spx), className: pnlClass(spxReference.open_change_from_prior_close_percent), changes: [
      {text: `${signedPercentPoints(spxReference.open_change_from_prior_close_percent)} vs prior`, className: pnlClass(spxReference.open_change_from_prior_close_percent)},
    ]},
    {label: "Day high", display: value(spxReference.session_high_spx), className: pnlClass(spxReference.session_high_change_from_prior_close_percent), changes: spxReference.session_high_spx == null ? [] : [
      {text: `${signedPercentPoints(spxReference.session_high_change_from_prior_close_percent)} vs prior`, className: pnlClass(spxReference.session_high_change_from_prior_close_percent)},
    ]},
    {label: "Day low", display: value(spxReference.session_low_spx), className: pnlClass(spxReference.session_low_change_from_prior_close_percent), changes: spxReference.session_low_spx == null ? [] : [
      {text: `${signedPercentPoints(spxReference.session_low_change_from_prior_close_percent)} vs prior`, className: pnlClass(spxReference.session_low_change_from_prior_close_percent)},
    ]},
    {label: "Current", display: value(spxReference.current_spx), className: pnlClass(spxReference.current_change_from_prior_close_percent), changes: [
      {text: `${signedPercentPoints(spxReference.current_change_from_prior_close_percent)} vs prior`, className: pnlClass(spxReference.current_change_from_prior_close_percent)},
      {text: `${signedPercentPoints(spxReference.current_change_from_open_percent)} vs open`, className: pnlClass(spxReference.current_change_from_open_percent)},
    ]},
    {label: "Close", display: spxReference.close_spx == null ? "Pending" : value(spxReference.close_spx), className: pnlClass(spxReference.close_change_from_prior_close_percent), changes: spxReference.close_spx == null ? [] : [
      {text: `${signedPercentPoints(spxReference.close_change_from_prior_close_percent)} vs prior`, className: pnlClass(spxReference.close_change_from_prior_close_percent)},
    ]},
  ]);
  const baselineNote = document.querySelector("#ledger-baseline-note");
  if (baselineNote) baselineNote.textContent = pnlSummary.daily_ledger_pnl == null
    ? "Daily P&L unavailable: prior-session closing equity is incomplete."
    : "Daily P&L is current ledger equity minus prior-session closing equity. Open-position marks include estimated entry/closing fees and exclude modeled slippage.";
  if (baselineNote && pnlSummary.accounting_basis_adjustment) baselineNote.textContent += ` Accounting-basis adjustment: ${money.format(pnlSummary.accounting_basis_adjustment)}; this removes modeled slippage and is not trading profit.`;
  summaryMetrics("#evaluation-metrics", [
    ["Candidates examined", value(funnel.candidates_examined)], ["Terminal positive", value(funnel.terminal_positive_candidates)],
    ["Path confirmed", value(funnel.path_confirmed_candidates)],
    ["Eligible", value(funnel.eligible_candidates)], ["Entry orders submitted", value(funnel.orders_submitted)],
    ["Entries filled", value(funnel.trades_filled)], ["Open positions", value(funnel.trades_open)],
    ["Entry fill slippage", value(daily.entry_activity?.entry_slippage, money), slippageClass(daily.entry_activity?.entry_slippage)],
  ]);
  const entrySlippageNote = document.querySelector("#entry-slippage-note");
  if (entrySlippageNote) entrySlippageNote.textContent = `Entry fill slippage: requested credit minus filled credit, in dollars. Positive is worse; negative is price improvement. Measured for ${daily.entry_activity?.measured_trades ?? 0} of ${daily.entry_activity?.filled_trades ?? 0} filled trades today.`;
  renderFunnelHistory(daily.funnel_history || {});
  renderMarketOpportunities(daily.market_opportunities, daily.market_opportunity_snapshots);
  renderPutBumpOpportunities(daily.put_bump_opportunities, daily.put_bump_opportunity_snapshots);
  summaryMetrics("#exit-metrics", [
    ["Exits filled today", value(exitActivity.exits_filled)],
    ["Transaction costs on exits", value(exitActivity.transaction_costs, money)],
    ["Capital released by exits", value(exitActivity.released_capital, money)],
  ]);
  deployedCapacityChart(ledger.deployed_capacity_history || []);
  const sessionRollover = ledger.capacity.timed_capacity_rollover_fraction;
  const configuredRollover = ledger.capacity.configured_timed_capacity_rollover_fraction;
  const rolloverLabel = sessionRollover == null
    ? (configuredRollover == null ? "—" : percent.format(configuredRollover))
    : (configuredRollover != null && Math.abs(configuredRollover - sessionRollover) > 1e-9
      ? `${percent.format(sessionRollover)} session; ${percent.format(configuredRollover)} next policy`
      : percent.format(sessionRollover));
  const aggregateFraction = ledger.capacity.aggregate_equity_fraction;
  const aggregateLimitLabel = aggregateFraction == null
    ? "Aggregate active-reserve limit"
    : `Aggregate active-reserve limit (${percent.format(aggregateFraction)} of risk equity)`;
  metrics("#capacity-metrics", [
    ["Conservative risk equity", value(ledger.capacity.conservative_risk_equity_basis, money)],
    [aggregateLimitLabel, value(ledger.capacity.aggregate_capacity, money)],
    ["Aggregate active reserve", value(ledger.capacity.aggregate_reserved_capacity ?? ledger.capacity.total_position_reserve ?? summary.reserved_risk, money), capacityClass(ledger.capacity.aggregate_reserved_capacity ?? ledger.capacity.total_position_reserve ?? summary.reserved_risk)],
    ["Aggregate capacity available", value(ledger.capacity.aggregate_available_capacity, money), capacityClass(ledger.capacity.aggregate_available_capacity)],
    ["Daily new-entry limit", value(ledger.capacity.daily_new_capacity_limit ?? ledger.capacity.timed_capacity_total, money)],
    ["Daily capacity effectively unlocked", value(ledger.capacity.timed_capacity_released, money)],
    ["Daily capacity consumed", value(ledger.capacity.daily_new_capacity_consumed ?? ledger.capacity.capacity_reserved_today, money), capacityClass(ledger.capacity.daily_new_capacity_consumed ?? ledger.capacity.capacity_reserved_today)],
    ["Daily new-entry capacity available", value(ledger.capacity.daily_new_capacity_available ?? ledger.capacity.available_capacity, money), capacityClass(ledger.capacity.daily_new_capacity_available ?? ledger.capacity.available_capacity)],
    ["Long-dated (4+ sessions) limit", value(ledger.capacity.long_dated_capacity, money)],
    ["Long-dated active reserve", value(ledger.capacity.long_dated_reserved_capacity, money), capacityClass(ledger.capacity.long_dated_reserved_capacity)],
    ["Long-dated capacity available", value(ledger.capacity.long_dated_available_capacity ?? ledger.capacity.seven_dte_available_capacity, money), capacityClass(ledger.capacity.long_dated_available_capacity ?? ledger.capacity.seven_dte_available_capacity)],
    ["Total put reserve", value(ledger.capacity.total_put_reserve, money), capacityClass(ledger.capacity.total_put_reserve)],
    ["Total call reserve", value(ledger.capacity.total_call_reserve, money), capacityClass(ledger.capacity.total_call_reserve)],
    ["Lowest nearby-interval headroom", value(ledger.capacity.nearby_interval_headroom, money), capacityClass(ledger.capacity.nearby_interval_headroom)],
    [`Carried from prior window (${rolloverLabel})`, value(ledger.capacity.timed_capacity_carried_forward, money), capacityClass(ledger.capacity.timed_capacity_carried_forward)],
    ["Unused capacity forfeited today", value(ledger.capacity.timed_capacity_forfeited, money), capacityClass(ledger.capacity.timed_capacity_forfeited)],
  ]);
  const bumpCapacity = daily.put_bump_capacity || {};
  const bumpHourlyUsed = bumpCapacity.submissions_this_hour;
  const bumpHourlyLimit = bumpCapacity.maximum_submissions_per_hour;
  metrics("#put-bump-capacity-metrics", [
    ["Put-bump sleeve limit", value(bumpCapacity.capacity, money)],
    ["Put-bump active reserve", value(bumpCapacity.reserved, money), capacityClass(bumpCapacity.reserved)],
    ["Put-bump available", value(bumpCapacity.available, money), capacityClass(bumpCapacity.available)],
    ["Put-bump hourly entries", bumpHourlyUsed == null || bumpHourlyLimit == null ? "—" : `${number.format(bumpHourlyUsed)} / ${number.format(bumpHourlyLimit)} used`, bumpCapacity.hourly_submission_available === false ? "negative" : "positive"],
  ]);
  const meicCapacity = daily.meic_capacity || {};
  const meicHourlyUsed = meicCapacity.submissions_this_hour;
  const meicHourlyLimit = meicCapacity.maximum_submissions_per_hour;
  metrics("#meic-capacity-metrics", [
    ["MEIC separate sleeve limit", value(meicCapacity.capacity, money)],
    ["MEIC active reserve", value(meicCapacity.reserved, money), capacityClass(meicCapacity.reserved)],
    ["MEIC available", value(meicCapacity.available, money), capacityClass(meicCapacity.available)],
    ["MEIC timed daily available", value(meicCapacity.daily_available, money), capacityClass(meicCapacity.daily_available)],
    ["MEIC long-dated available", value(meicCapacity.long_dated_available, money), capacityClass(meicCapacity.long_dated_available)],
    ["MEIC lowest directional headroom", value(meicCapacity.lowest_directional_headroom, money), capacityClass(meicCapacity.lowest_directional_headroom)],
    ["MEIC hourly entries", meicHourlyUsed == null || meicHourlyLimit == null ? "—" : `${number.format(meicHourlyUsed)} / ${number.format(meicHourlyLimit)} used`, meicCapacity.hourly_submission_available === false ? "negative" : "positive"],
  ]);
  // The payload is already scoped to the displayed session. Keep positions
  // that settled today so their final realized value remains visible after
  // expiration; positions closed before this session are absent upstream.
  const currentPositionPnl = daily.position_pnl || [];
  const positionPalette = [
    "#F76915", "#C5A900", "#84B82A", "#2FA236", "#FD0100", "#8B5CF6",
    "#0891B2", "#DB2777", "#A16207", "#64748B", "#2563EB", "#9333EA",
  ];
  const positionColor = (label, index) => {
    const match = String(label || "").match(/(\d+)$/);
    const ordinal = match ? Math.max(0, Number(match[1]) - 1) : index;
    return positionPalette[ordinal] || `hsl(${Math.round((ordinal * 137.508) % 360)} 62% 42%)`;
  };
  const positionSeries = currentPositionPnl.map((item, index) => ({
    rows: item.points, x: "time_et", y: "net_pnl", label: `${item.position} · expiry ${item.exit_date_group || "unknown"}`,
    color: positionColor(item.position, index), width: 2.4, dashCarriedForward: true,
  }));
  const positionMarkers = currentPositionPnl.flatMap(item => item.points
    .filter(point => ["Entry", "Wing exit", "Exit"].includes(point.event))
    .map(point => ({ ...point, position: item.position })));
  const easternOffset = [...(daily.spx_history || []), ...(daily.portfolio_pnl || [])]
    .map(row => String(row.time_et || "").match(/([+-]\d{2}:\d{2})$/)?.[1])
    .find(Boolean) || "-05:00";
  const marketCloseTimeEt = `${pub.trade_date}T16:00:00${easternOffset}`;
  const spxSeries = {
    rows: daily.spx_history || [], x: "time_et", y: "spx", label: "SPX",
    color: "#aeb4bd", width: 2.5, dash: "7 5", axis: "right", shadeRelativeToFirst: true,
    aboveColor: "#2fa236", belowColor: "#fd0100",
  };
  const closeExpirationRule = {
    time: marketCloseTimeEt, label: "4:00 PM ET · close / expiration",
    color: "#667085", dash: "6 5", width: 1.75,
  };
  lineChart("#portfolio-spx-chart", [
    { rows: daily.portfolio_pnl, x: "time_et", y: "net_pnl", label: "TOTAL", color: "#333ED4", width: 4 },
    spxSeries,
  ], {
    money: true, height: 465, includeZero: true,
    leftTickQuantum: 250, leftTickMinimumCount: 5, leftTickMaximumCount: 10, leftTickTargetCount: 7,
    rightTickStep: 25,
    label: "Daily total portfolio P&L with SPX",
    verticalRules: [closeExpirationRule],
    carriedForwardLegend: true,
  });
  lineChart("#current-position-chart", positionSeries.length ? [...positionSeries, spxSeries] : [], {
    money: true, height: 465, includeZero: true,
    leftTickQuantum: 250, leftTickMinimumCount: 5, leftTickMaximumCount: 10, leftTickTargetCount: 7,
    rightTickStep: 25,
    label: "Today’s position P&L", markers: positionMarkers,
    verticalRules: [closeExpirationRule],
    carriedForwardLegend: true, estimatedMarkLegend: true,
  });
  const portfolioChartNode=document.querySelector("#portfolio-spx-chart");
  const currentPositionChartNode=document.querySelector("#current-position-chart");
  if((daily.carried_forward_mark_count||daily.stale_mark_count)>0){
    const count=daily.carried_forward_mark_count||daily.stale_mark_count;
    if(portfolioChartNode){
      const warning=document.createElement("p");warning.className="chart-note";
      warning.textContent=`TOTAL retains the last accepted accounting mark during quote gaps affecting ${count} position(s).`;
      portfolioChartNode.appendChild(warning);
    }
    if(currentPositionChartNode){
      const warning=document.createElement("p");warning.className="chart-note";
      warning.textContent=`Long-dashed segments retain the last accepted accounting mark during quote gaps. Dotted segments use bounded zero-bid midpoint estimates when fresh asks and current SPX support them.`;
      currentPositionChartNode.appendChild(warning);
    }
  }
  if(currentPositionChartNode && daily.estimated_mark_count>0 && !(daily.carried_forward_mark_count||daily.stale_mark_count)){
    const note=document.createElement("p");note.className="chart-note";
    note.textContent=`Dotted segments use bounded zero-bid midpoint estimates for ${daily.estimated_mark_count} position(s); these are fair-value estimates, not executable closing quotes.`;
    currentPositionChartNode.appendChild(note);
  }
  const tradeColumns = [
    ["Pos.", "position", null, null, "Position"], ["Type", "record_type", null, compactRecordType, "Record type"], ["Strat.", "strategy", null, compactStrategy, "Strategy: IC = iron condor; BPS = bull-put spread; BCS = bear-call spread"], ["DTE", "dte", null, null, "Entry DTE"],
    ["Status", "status", null, compactStatus],
    ["SPX zone", "spx_position_zone", null, positionZoneBadge, "Current SPX location"],
    ["SPX map", "spx_position_zone", null, positionMap, "Position map"],
    ["Entry", "entry_time_et", null, shortTime, "Entry time (ET)"],
    ["SPX entry", "spx_at_entry", null, v => value(v, number), "SPX at entry"],
    ["Expiry", "expiration_date", null, shortDate],
    ["Exp. return", "modeled_expected_return", null, v => value(v, percent), "Modeled expected return"],
    ["Full-credit P", "probability_of_full_credit", null, fullCreditProbability, "Probability of full credit"],
    ["Q−P (pp)", "entry_q_minus_p", null, v => v === null || v === undefined ? "—" : `${Number(v) >= 0 ? "+" : ""}${(Number(v) * 100).toFixed(2)} pp`],
    ["Reserve", "total_short_reserve", null, v => value(v, money), "Total reserve"],
    ["Call res.", "short_call_reserve", null, v => value(v, money), "Short-call reserve"],
    ["Put res.", "short_put_reserve", null, v => value(v, money), "Short-put reserve"], ["Max profit", "maximum_profit", pnlClass, v => value(v, money), "Maximum profit"], ["Base EV", "base_expected_net_pnl", pnlClass, v => value(v, money), "Base expected net P&L"],
    ["uPnL", "unrealized_net_pnl", pnlClass, v => value(v, money), "Unrealized P&L"], ["Realized", "realized_net_pnl", pnlClass, v => value(v, money)],
    ["Best uPnL", "maximum_unrealized_pnl", pnlClass, v => value(v, money), "Best observed unrealized P&L"], ["Worst uPnL", "minimum_unrealized_pnl", pnlClass, v => value(v, money), "Worst observed unrealized P&L"],
    ["Partial exit", "partial_exit_time_et", null, shortTime, "First independently filled wing exit (ET)"],
    ["Partial debit", "partial_exit_debit_total", null, v => value(v, number), "Total option-point debit paid for independently closed wings"],
    ["Exit", "exit_time_et", null, shortTime, "Exit time (ET)"],
    ["Reason", "exit_reason", null, compactExitReason, "Exit reason"],
  ];
  const putBumpTrades = (daily.trades || []).filter(
    row => row.paper_program_id === "PUT_BUMP_50_POINT_V1"
  );
  const meicTrades = (daily.trades || []).filter(
    row => row.paper_program_id === "MEIC_18X_EQUAL_CREDIT_V1"
  );
  const xdteTrades = (daily.trades || []).filter(
    row => !["PUT_BUMP_50_POINT_V1", "MEIC_18X_EQUAL_CREDIT_V1"].includes(row.paper_program_id)
  );
  table("#trade-table", tradeColumns, xdteTrades);
  table("#put-bump-trade-table", tradeColumns, putBumpTrades);
  table("#meic-trade-table", tradeColumns, meicTrades);
  positionOutcomeChart("#position-outcome-chart", daily.trades);
  renderSettlementScenarioHorizons(
    daily.settlement_scenario_horizons || [
      daily.settlement_scenarios,
      daily.settlement_scenarios_next_session,
    ],
    daily.settlement_scenario_horizons_after_midnight || [],
    daily.settlement_scenario_roll_forward_at_et,
    daily.settlement_scenario_history
  );
  const averages = ledger.trade_averages || {};
  metrics("#ledger-metrics", [
    ["Starting cash", value(summary.starting_cash, money)], ["Equity", value(summary.equity, money)],
    ["Realized P&L", value(summary.realized_pnl, money), pnlClass(summary.realized_pnl)], ["Unrealized P&L", value(summary.unrealized_pnl, money), pnlClass(summary.unrealized_pnl)],
    ["Reserved risk", value(summary.reserved_risk, money)], ["Available capacity", value(ledger.capacity.available_capacity, money)],
    ["Open positions", value(summary.open_positions)], ["Closed trades", value(summary.closed_trades)],
    ["Average P&L / trade", value(averages.average_net_pnl, money), pnlClass(averages.average_net_pnl)],
    ["Average capacity / trade", value(averages.average_capacity, money)],
    ["Average return / trade", value(averages.average_return, percent), pnlClass(averages.average_return)],
    ["Average duration / trade", averages.average_duration_hours == null ? "—" : `${number.format(averages.average_duration_hours)} hours`],
  ]);
  const programLedger = ledger.programs || [];
  metrics("#program-ledger-metrics", programLedger.flatMap(program => [
    [`${program.label} open`, value(program.open_positions)],
    [`${program.label} active reserve`, value(program.active_reserve, money), capacityClass(program.active_reserve)],
    [`${program.label} unrealized`, value(program.unrealized_pnl, money), pnlClass(program.unrealized_pnl)],
    [`${program.label} settled`, value(program.settled_trades)],
    [`${program.label} realized`, value(program.realized_pnl, money), pnlClass(program.realized_pnl)],
  ]));
  portfolioDailyChart("#portfolio-chart", ledger.portfolio_daily || [], [], ledger.portfolio_pnl || []);
  const settledHistory = (ledger.portfolio_daily || []).filter(row => row.basis === "SETTLED_TRADES_ONLY");
  const settledCoverage = settledHistory.at(-1);
  document.querySelector("#expected-entry-coverage").textContent = settledCoverage
    ? `Saved entry-time expectations available for ${settledCoverage.modeled_settled_trades_to_date} of ${settledCoverage.settled_trades_to_date} settled trades. Both cumulative lines recognize trades on settlement dates; open positions are excluded. Missing estimates create a gap rather than a partial total.`
    : "No settled-trade history is available.";
  table("#calibration-table", [
    ["Frequency", "frequency"], ["Period", "period"], ["Trades", "closed_trades"],
    ["Risk deployed", "gross_risk_deployed", null, v => value(v, money)],
    ["Candidate EV", "candidate_expected_net_pnl", pnlClass, v => value(v, money)],
    ["Fill-adjusted EV", "actual_credit_adjusted_expected_net_pnl", pnlClass, v => value(v, money)],
    ["Fill coverage", "actual_credit_adjusted_trades"],
    ["Realized", "realized_net_pnl", pnlClass, v => value(v, money)],
    ["Vs candidate", "candidate_forecast_error", pnlClass, v => value(v, money)],
    ["Vs fill-adjusted", "actual_credit_adjusted_forecast_error", pnlClass, v => value(v, money)],
    ["Candidate return", "candidate_expected_return_on_allocation", null, v => value(v, percent)],
    ["Fill-adjusted return", "actual_credit_adjusted_expected_return_on_allocation", null, v => value(v, percent)],
    ["Realized return", "realized_return_on_allocation", null, v => value(v, percent)],
    ["Candidate error SD", "candidate_normalized_error_standard_deviation", null, v => value(v, percent)],
    ["Fill-adjusted error SD", "actual_credit_adjusted_normalized_error_standard_deviation", null, v => value(v, percent)],
  ], ledger.calibration_periods);
  document.querySelector("#trade-average-coverage").textContent = `Settled trades only (${averages.settled_trades || 0}). Duration includes nights and weekends. Duration observations: ${averages.duration_samples || 0}; missing inputs make that average unavailable.`;
  const perf = ledger.performance;
  table("#program-performance-table", [
    ["Program", "label"], ["Settled", "trades"],
    ["Deployed capital", "deployed_capital", null, v => value(v, money)],
    ["Net P&L", "net_pnl", pnlClass, v => value(v, money)],
    ["Net return", "net_return_on_deployed_capital", pnlClass, v => value(v, percent)],
    ["Win rate", "win_rate", null, v => value(v, percent)],
    ["Expectancy / trade", "expectancy_return_per_trade", pnlClass, v => value(v, percent)],
  ], perf.by_program || []);
  const lossWithPercentage = (amount, percentage) => amount == null
    ? "—"
    : `${money.format(amount)}${percentage == null ? "" : ` (${percent.format(percentage)})`}`;
  metrics("#performance-metrics", [
    ["Settled trades", value(perf.settled_trades)], ["Trading days", value(perf.trading_days)], ["Total net P&L ($)", value(perf.total_net_pnl, money), pnlClass(perf.total_net_pnl)], ["Net return on deployed capital", value(perf.net_return_on_deployed_capital, percent), pnlClass(perf.net_return_on_deployed_capital)],
    ["Expectancy / trade", value(perf.expectancy_return_per_trade, percent), pnlClass(perf.expectancy_return_per_trade)], ["Win rate", value(perf.trade_win_rate, percent)], ["Full-credit (%)", value(perf.full_credit_rate, percent)], ["Max realized drawdown", lossWithPercentage(perf.maximum_realized_drawdown, perf.maximum_realized_drawdown_percentage)], ["Max daily realized loss", lossWithPercentage(perf.maximum_daily_realized_loss, perf.maximum_daily_realized_loss_percentage)],
  ]);
  const fullCreditNote = document.querySelector('#full-credit-note');
  if(fullCreditNote) fullCreditNote.textContent = `Full credit: ${perf.full_credit_trades ?? '—'} of ${perf.settled_trades ?? '—'} settled trades retained the entire premium at expiration before fees. Known outcomes: ${perf.full_credit_samples ?? '—'}. Early closes count as not full credit; missing outcome data makes the percentage unavailable.`;
  const groups = [
    ...perf.by_strategy.map(r => ({ dimension: "Strategy", group: r.strategy, ...r })),
    ...perf.by_dte.map(r => ({ dimension: "DTE", group: r.dte, ...r })),
    ...(perf.by_entry_time || []).map(r => ({ dimension: "Entry time (ET)", group: r.entry_time_bucket, ...r })),
    ...(perf.by_vix_regime || []).map(r => ({ dimension: "Entry VIX regime", group: r.vix_regime, ...r })),
  ];
  table("#performance-table", [
    ["Dimension", "dimension"], ["Group", "group"], ["Trades", "trades"], ["Win rate", "win_rate", null, v => value(v, percent)],
    ["Total net ($)", "net_pnl", pnlClass, v => value(v, money)], ["Net return (%)", "net_return_on_deployed_capital", pnlClass, v => value(v, percent)], ["Expectancy / trade", "expectancy_return_per_trade", pnlClass, v => value(v, percent)],
  ], groups);
  if(!historicalDate)lastRenderedPublicationAt=publicationAt;
  return publicationAt;
}

async function refresh({ manual = false } = {}) {
  if (refreshInFlight) return false;
  let succeeded = false;
  refreshInFlight = true;
  updateRefreshButton();
  try {
    const publicationWait = manual ? 0 : publicationWindowDelay();
    if (publicationWait > 0) await new Promise(resolve => setTimeout(resolve, publicationWait));
    const expectedBoundary=Math.floor(Date.now()/autoRefreshIntervalMilliseconds)*autoRefreshIntervalMilliseconds;
    let publishedAt=await load({historicalDate:activeHistoricalDate});
    // A slow publisher may finish after the normal 90-second grace.
    // Retry only automatic refreshes; manual requests always fetch immediately.
    for(let retry=0; !manual && !activeHistoricalDate && publishedAt<expectedBoundary && retry<3; retry++){
      await new Promise(resolve=>setTimeout(resolve,20000));
      publishedAt=await load();
    }
    lastSuccessfulRefreshAt = Date.now();
    succeeded = true;
  } catch (error) {
    showLoadError(error, lastSuccessfulRefreshAt > 0);
  } finally {
    refreshInFlight = false;
    updateRefreshButton();
  }
  return succeeded;
}

function initializeThesisBanner() {
  const box = document.querySelector("#thesis-banner");
  const button = document.querySelector("#load-thesis-animation");
  const hint = document.querySelector("#thesis-animation-hint");
  if (!box || !button || !hint) return;
  button.addEventListener("click", () => {
    if (button.disabled) return;
    button.disabled = true;
    box.setAttribute("aria-busy", "true");
    hint.textContent = "Loading animation…";
    // Create and request the image only after explicit mouse/keyboard activation.
    const image = document.createElement("img");
    image.className = "thesis-banner-image";
    image.width = 2000;
    image.height = 400;
    image.alt = "Animated steamroller and a person collecting coins along a road.";
    image.decoding = "async";
    image.onload = () => {
      box.setAttribute("aria-busy", "false");
      box.replaceChildren(image);
    };
    image.onerror = () => {
      box.setAttribute("aria-busy", "false");
      button.disabled = false;
      hint.textContent = "Animation could not load. Click to try again.";
    };
    image.src = button.dataset.bannerSrc;
  });
}

initializeTabbedNavigation();
initializeThesisBanner();

document.querySelector("#refresh-feed").addEventListener("click", () => {
  refresh({ manual: true });
});

function initializeSnapshotDateSelector() {
  const form = document.querySelector("#snapshot-date-form");
  const input = document.querySelector("#snapshot-date");
  const latest = document.querySelector("#load-latest-snapshot");
  const status = document.querySelector("#snapshot-date-status");
  const etParts = new Intl.DateTimeFormat("en-US", {
    timeZone:"America/New_York", year:"numeric", month:"2-digit", day:"2-digit",
  }).formatToParts(new Date());
  const etPart = type => Number(etParts.find(part => part.type === type).value);
  const today = new Date(Date.UTC(
    etPart("year"), etPart("month") - 1, etPart("day"), 12,
  ));
  const maximum = new Date(today.getTime() - 24 * 60 * 60 * 1000);
  const minimum = new Date(today.getTime() - 30 * 24 * 60 * 60 * 1000);
  const iso = date => date.toISOString().slice(0, 10);
  input.min = iso(minimum);
  input.max = iso(maximum);
  input.value = iso(maximum);
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const selected = input.value;
    if (!selected || selected < input.min || selected > input.max) {
      status.textContent = "Choose a date within the prior 30 calendar days.";
      return;
    }
    activeHistoricalDate = selected;
    latest.hidden = false;
    status.textContent = `Loading ${selected} only…`;
    const loaded = await refresh({manual:true});
    status.textContent = loaded
      ? `Showing saved ${selected}. Automatic live refresh is paused.`
      : `The saved ${selected} snapshot could not be loaded.`;
    if (!loaded) {
      activeHistoricalDate = null;
      latest.hidden = true;
    }
  });
  latest.addEventListener("click", async () => {
    activeHistoricalDate = null;
    latest.hidden = true;
    status.textContent = "Loading the latest snapshot…";
    const loaded = await refresh({manual:true});
    status.textContent = loaded
      ? "Latest snapshot active. Prior dates load only after selection."
      : "The latest snapshot could not be loaded.";
  });
}

initializeSnapshotDateSelector();

function showLoadError(error, preserveCurrent = false) {
  const warning = document.querySelector("#data-warning"); warning.classList.remove("hidden");
  warning.textContent = preserveCurrent
    ? `Automatic refresh failed; the last successfully loaded snapshot remains displayed: ${error.message}`
    : `The public snapshot could not be loaded: ${error.message}`;
  if (!preserveCurrent) {
    document.querySelector("#status-badge").textContent = "DATA UNAVAILABLE";
    document.querySelector("#readiness-badge").textContent = "READINESS UNKNOWN";
    document.querySelector("#readiness-badge").className = "badge badge--pending";
  }
}

const ACCESS_PASSWORD_SHA256 = "d5ec25c7971045ce2104605f72cd7b689a59da1b9af5474f58df1765d2c08a52";
const ACCESS_SESSION_KEY = "xdte-public-access-v2";

async function sha256Hex(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function unlockResearchSite() {
  document.body.classList.remove("access-locked");
  document.querySelector("#access-gate").hidden = true;
}

async function requireResearchAccess() {
  if (sessionStorage.getItem(ACCESS_SESSION_KEY) === ACCESS_PASSWORD_SHA256) {
    unlockResearchSite();
    return;
  }
  const form = document.querySelector("#access-gate-form");
  const password = document.querySelector("#access-password");
  const error = document.querySelector("#access-gate-error");
  await new Promise(resolve => {
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const suppliedHash = await sha256Hex(password.value);
      if (suppliedHash !== ACCESS_PASSWORD_SHA256) {
        error.textContent = "That password was not recognized.";
        password.value = "";
        password.focus();
        return;
      }
      sessionStorage.setItem(ACCESS_SESSION_KEY, suppliedHash);
      error.textContent = "";
      unlockResearchSite();
      resolve();
    });
  });
}

async function startResearchSite() {
  await requireResearchAccess();
  scheduleAutomaticRefresh();
  document.addEventListener("visibilitychange", () => {
    if (!activeHistoricalDate && !document.hidden && Date.now() - lastSuccessfulRefreshAt >= autoRefreshIntervalMilliseconds) refresh();
  });
  refresh({ manual: true });
}

startResearchSite();
