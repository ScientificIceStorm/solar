// Season charts use the same filtered team rows as the leaderboard.
(() => {
  const e = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;',
  })[char]);
  const number = new Intl.NumberFormat(undefined, {maximumFractionDigits:1});
  const month = new Intl.DateTimeFormat(undefined, {month:'short', day:'numeric', timeZone:'UTC'});
  const fmt = value => Number.isFinite(value) ? number.format(value) : '—';
  const date = value => value && Number.isFinite(new Date(value).getTime()) ? month.format(new Date(value)) : '—';
  const mean = values => values.length ? values.reduce((sum,value)=>sum+value,0)/values.length : null;
  const median = values => {
    if (!values.length) return null;
    const sorted = [...values].sort((a,b)=>a-b);
    return (sorted[Math.floor((sorted.length-1)/2)] + sorted[Math.floor(sorted.length/2)])/2;
  };
  const width = 560, height = 284, left = 57, right = 20, top = 18, bottom = 49;
  const plotWidth = width-left-right, plotHeight = height-top-bottom;
  const colors = {championship:'#bd8139',signature:'#1f9f91',local:'#527db4',team:'#4b80cb',future:'#98a9bd'};
  const state = {x:'combinedScore',y:'rating',minMatches:8,eventTier:'all',eventRegion:'all',eventQuery:'',eventSort:'strength',eventLimit:20};
  const reports = new Map();
  const histories = new Map();
  const metrics = {
    rating:'OpenSkill', score:'Solar score', winRate:'Win %', averagePoints:'Average points',
    averageConceded:'Average conceded', opr:'OPR', dpr:'DPR', ccwm:'CCWM',
    matches:'Rated matches', eventsPlayed:'Events played', combinedScore:'Skills',
    driverScore:'Driving Skills', programmingScore:'Autonomous Skills', awardCount:'Awards',
  };
  const matrixMetrics = ['rating','winRate','averagePoints','averageConceded','opr','ccwm','combinedScore','awardCount'];
  const eventSorts = {strength:'Field strength',teams:'Field size',averageScore:'Average score',medianMargin:'Median margin',qualificationMatches:'Qualifications'};
  const titleTier = {championship:'Championship',signature:'Signature',local:'Other',future:'Upcoming'};
  const select = (label, key, options, chosen) => '<label>'+e(label)+'<select data-insight-option="'+key+'">'+
    Object.entries(options).map(([value,name])=>'<option value="'+e(value)+'"'+
      (String(chosen)===value?' selected':'')+'>'+e(name)+'</option>').join('')+'</select></label>';
  const stat = (label,value,detail) => '<div><span>'+e(label)+'</span><b>'+e(value)+'</b><small>'+e(detail)+'</small></div>';
  const card = (title, subtitle, body, extra = '') => '<section class="analysis-card '+extra+'"><header><h3>'+
    e(title)+'</h3>'+(subtitle?'<p>'+e(subtitle)+'</p>':'')+'</header>'+body+'</section>';
  const empty = message => '<p class="analysis-empty" role="status">'+e(message)+'</p>';
  const legend = keys => '<div class="analysis-legend">'+keys.map(key=>'<span><i style="--dot:'+colors[key]+'"></i>'+e(titleTier[key])+'</span>').join('')+'</div>';

  function correlation(points) {
    const n = points.length;
    if (n < 3) return {n, r:null};
    const mx = mean(points.map(point=>point.x)), my = mean(points.map(point=>point.y));
    let xx = 0, yy = 0, xy = 0;
    for (const {x,y} of points) {
      xx += (x-mx)**2;
      yy += (y-my)**2;
      xy += (x-mx)*(y-my);
    }
    if (!xx || !yy) return {n,r:null};
    return {n, r:Math.min(1,Math.max(-1,xy/Math.sqrt(xx*yy))), slope:xy/xx, intercept:my-xy/xx*mx};
  }

  function axis(values, zero = false) {
    const minimum = zero ? 0 : Math.min(...values);
    const maximum = Math.max(...values);
    const target = Math.max(maximum-minimum,1)/5;
    const factor = 10 ** Math.floor(Math.log10(target));
    const step = ([1,2,2.5,5,10].find(n=>n*factor>=target) || 10)*factor;
    const min = Math.floor(minimum/step)*step;
    const max = Math.max(min+step,Math.ceil(maximum/step)*step);
    return {min,max,values:Array.from({length:Math.round((max-min)/step)+1},(_,i)=>min+i*step)};
  }

  function addScatter(container, points, labels, {zeroX=false,zeroY=false}={}) {
    if (!points.length) { container.innerHTML=empty('No records have values for both metrics.'); return; }
    const a = axis(points.map(p=>p.x),zeroX), b = axis(points.map(p=>p.y),zeroY);
    const sx = value => left + plotWidth*(value-a.min)/(a.max-a.min);
    const sy = value => top + plotHeight*(b.max-value)/(b.max-b.min);
    const fit = correlation(points);
    const stride = Math.max(1,Math.ceil(points.length/1700));
    const displayed = points.filter((_,index)=>index%stride===0);
    const guides = b.values.map(value=>'<line x1="'+left+'" x2="'+(width-right)+'" y1="'+sy(value)+'" y2="'+sy(value)+'"/>'+
      '<text text-anchor="end" x="'+(left-8)+'" y="'+(sy(value)+4)+'">'+fmt(value)+'</text>').join('') +
      a.values.map(value=>'<text text-anchor="middle" x="'+sx(value)+'" y="'+(height-bottom+17)+'">'+fmt(value)+'</text>').join('');
    const dots = displayed.map(({x,y,category},i)=>'<circle data-point="'+i+'" cx="'+sx(x)+'" cy="'+sy(y)+
      '" r="'+(displayed.length>800?2.2:3.2)+'" fill="'+(colors[category]||colors.team)+'"/>').join('');
    const line = fit.r===null ? '' : '<line class="analysis-regression" x1="'+sx(a.min)+'" x2="'+sx(a.max)+
      '" y1="'+sy(fit.intercept+fit.slope*a.min)+'" y2="'+sy(fit.intercept+fit.slope*a.max)+'"/>';
    const cut = 'plot-'+Math.random().toString(36).slice(2,10);
    container.innerHTML = '<div class="analysis-chart-meta"><strong>r '+(fit.r===null?'—':fit.r.toFixed(2))+'</strong><span>'+
      fmt(fit.n)+' paired records'+(stride>1?' · '+fmt(displayed.length)+' plotted':'')+'</span></div>'+
      '<svg class="analysis-plot" viewBox="0 0 '+width+' '+height+'" tabindex="0" role="group" aria-label="'+e(labels.join(' versus '))+
      '. Use left and right arrows to inspect points."><defs><clipPath id="'+cut+'"><rect x="'+left+'" y="'+top+'" width="'+plotWidth+'" height="'+plotHeight+'"/></clipPath></defs>'+
      '<g class="analysis-axis">'+guides+'<text x="'+(left+plotWidth/2)+'" y="'+(height-10)+'" text-anchor="middle">'+e(labels[0])+'</text>'+
      '<text x="-'+(top+plotHeight/2)+'" y="15" transform="rotate(-90)" text-anchor="middle">'+e(labels[1])+'</text></g>'+
      '<g clip-path="url(#'+cut+')">'+line+'<g class="analysis-points">'+dots+'</g></g></svg>'+
      '<p class="analysis-readout">Select a point to inspect its values.</p>';
    const plot = container.querySelector('svg'), readout = container.querySelector('.analysis-readout');
    let selected = -1;
    function show(index) {
      if (index === selected || !displayed[index]) return;
      plot.querySelector('.selected')?.classList.remove('selected');
      selected = index;
      plot.querySelector('[data-point="'+index+'"]')?.classList.add('selected');
      const point = displayed[index];
      readout.replaceChildren();
      if (point.href) {
        const link = document.createElement('a');
        link.href = point.href; link.textContent = point.label;
        readout.append(link);
      } else readout.append(point.label);
      readout.append(' · '+labels[0]+' '+fmt(point.x)+' · '+labels[1]+' '+fmt(point.y));
      if (point.extra) readout.append(' · '+point.extra);
    }
    plot.addEventListener('pointermove',event=>{
      const point = event.target.closest('[data-point]');
      if (point) show(Number(point.dataset.point));
    });
    plot.addEventListener('click',event=>{
      const point = event.target.closest('[data-point]');
      if (point) show(Number(point.dataset.point));
    });
    plot.addEventListener('keydown',event=>{
      if (event.key==='ArrowLeft' || event.key==='ArrowRight') {
        show(Math.min(displayed.length-1,Math.max(0,selected+(event.key==='ArrowRight'?1:-1))));
        event.preventDefault();
      } else if (event.key==='Enter') {
        const link = readout.querySelector('a');
        if (link) link.click();
      }
    });
  }

  function metricBars(entries, label) {
    if (!entries.length) return empty('No data for this selection.');
    const maximum = Math.max(1,...entries.map(row=>row.value));
    return '<ul class="analysis-bars" aria-label="'+e(label)+'">'+entries.map(row=>
      '<li><span>'+e(row.label)+(row.note?'<small>'+e(row.note)+'</small>':'')+
      '</span><i style="--bar:'+100*row.value/maximum+'%"><b></b></i><strong>'+fmt(row.value)+'</strong></li>').join('')+'</ul>';
  }

  function overview(container, context) {
    const rated = context.rows.filter(row=>row.skill?.matches);
    const scores = rated.map(row=>row.averagePoints).filter(Number.isFinite);
    const groups = new Map();
    const top = new Set([...rated].sort((a,b)=>a.rank-b.rank).slice(0,100));
    for (const row of rated) {
      const country = row.country || 'Unlisted';
      const entry = groups.get(country) || {label:country,value:0,leaders:0};
      entry.value++;
      if (top.has(row)) entry.leaders++;
      groups.set(country,entry);
    }
    const countries = [...groups.values()].sort((a,b)=>b.value-a.value).slice(0,10)
      .map(row=>({...row,note:row.leaders?row.leaders+' in filtered top 100':''}));
    const counts = Array.from({length:10},()=>0);
    for (const row of rated) {
      const value = context.value(row,'winRate');
      if (Number.isFinite(value)) counts[Math.max(0,Math.min(9,Math.floor(value/10)))]++;
    }
    const hist = counts.map((value,i)=>({label:(10*i)+'–'+(10*i+10)+'%',value}));
    container.innerHTML = '<div class="analysis-summary">'+stat('Rated teams',fmt(rated.length),'In the current filters')+
      stat('Regions represented',fmt(groups.size-(groups.has('Unlisted')?1:0)),'Countries with rated teams')+
      stat('Average alliance score',fmt(mean(scores)),fmt(scores.length)+' teams with scores')+
      stat('Teams with Skills',fmt(rated.filter(row=>row.combinedScore>0).length),'Posted combined scores')+'</div>'+
      '<div class="analysis-grid">'+card('Teams by country','Counts and top-100 places in the current filters.',metricBars(countries,'Rated teams by country'))+
      card('Win-rate distribution','Share of matches won by rated teams.',metricBars(hist,'Win rate distribution'))+
      card('Driving and autonomous Skills','Compare the two components of posted Skills scores.','<div data-overview-scatter></div>','wide')+'</div>';
    addScatter(container.querySelector('[data-overview-scatter]'),teamPoints(context,'driverScore','programmingScore',0).filter(p=>p.x>0||p.y>0),
      [metrics.driverScore,metrics.programmingScore],{zeroX:true,zeroY:true});
  }

  function teamPoints(context,x,y,minimum,details=true) {
    return context.rows.filter(row=>(row.skill?.matches||0)>=minimum).flatMap(row=>{
      const a=context.value(row,x),b=context.value(row,y);
      if (!Number.isFinite(a) || !Number.isFinite(b)) return [];
      return details ? [{x:a,y:b,label:row.teamNumber+' '+(row.teamName||''),href:context.teamHref(row.teamNumber),
        extra:(row.skill?.matches||0)+' rated matches'}] : [{x:a,y:b}];
    });
  }

  function correlations(container,context) {
    const controls = '<div class="analysis-controls">'+select('Horizontal axis','x',metrics,state.x)+
      select('Vertical axis','y',metrics,state.y)+select('Minimum rated matches','minMatches',{0:'Any',4:'4',8:'8',16:'16',30:'30'},state.minMatches)+'</div>';
    const matrix = '<div class="analysis-matrix-wrap"><table class="analysis-matrix"><thead><tr><th scope="col">Metric</th>'+
      matrixMetrics.map(key=>'<th scope="col">'+e(metrics[key])+'</th>').join('')+'</tr></thead><tbody>'+
      matrixMetrics.map(y=>'<tr><th scope="row">'+e(metrics[y])+'</th>'+matrixMetrics.map(x=>{
        const {r,n}=correlation(teamPoints(context,x,y,Number(state.minMatches),false));
        const tint=r===null?'transparent':r<0?'rgba(193,114,51,'+(.1+Math.abs(r)*.45)+')':'rgba(48,126,183,'+(.1+Math.abs(r)*.45)+')';
        return '<td><button type="button" style="background:'+tint+'" data-pair="'+x+':'+y+
          '" aria-label="'+e(metrics[x]+' and '+metrics[y]+', '+fmt(n)+' teams')+'">'+(r===null?'—':r.toFixed(2))+'</button></td>';
      }).join('')+'</tr>').join('')+'</tbody></table></div>';
    container.innerHTML = card('Team correlations','Explore any two metrics. Pearson r measures their linear relationship.',controls+'<div data-correlation-plot></div>')+
      card('Correlation matrix','Select a cell to plot those metrics above.',matrix);
    addScatter(container.querySelector('[data-correlation-plot]'),teamPoints(context,state.x,state.y,Number(state.minMatches)),[metrics[state.x],metrics[state.y]]);
  }

  function timeline(events) {
    const weeks=new Map();
    const now=Date.now();
    for (const event of events) {
      const time=Date.parse(event.date);
      if (!Number.isFinite(time)) continue;
      const day=new Date(time);
      day.setUTCDate(day.getUTCDate()-(day.getUTCDay()+6)%7);
      day.setUTCHours(0,0,0,0);
      const week=+day;
      const row=weeks.get(week)||{championship:0,signature:0,local:0,future:0};
      row[time>now?'future':event.bucket in row?event.bucket:'local']++;
      weeks.set(week,row);
    }
    if (!weeks.size) return empty('No dated events for these filters.');
    const first=Math.min(...weeks.keys()),last=Math.max(...weeks.keys()),interval=7*86400000;
    const slots=Math.round((last-first)/interval)+1, step=plotWidth/slots;
    const ceiling=axis([...weeks.values()].map(row=>Object.values(row).reduce((a,b)=>a+b,0)),true);
    const y=value=>top+plotHeight*(1-value/ceiling.max);
    const keys=['local','signature','championship','future'];
    let svg='';
    for (const value of ceiling.values) svg+='<line x1="'+left+'" y1="'+y(value)+'" x2="'+(width-right)+'" y2="'+y(value)+'"/>'+
      '<text x="'+(left-7)+'" y="'+(y(value)+4)+'" text-anchor="end">'+fmt(value)+'</text>';
    const labels = [];
    for (let i=0;i<slots;i++){
      const time=first+i*interval, row=weeks.get(time)||{}, x=left+i*step;
      let stacked=0;
      for (const key of keys) {
        const count=row[key]||0;
        if(!count) continue;
        svg+='<rect x="'+(x+1)+'" y="'+y(stacked+count)+'" width="'+Math.max(1,step-2)+'" height="'+(y(stacked)-y(stacked+count))+
          '" fill="'+colors[key]+'"><title>'+e(date(time)+' · '+titleTier[key]+' · '+count)+'</title></rect>';
        stacked+=count;
      }
      if(i%Math.max(1,Math.ceil(slots/7))===0) labels.push('<text x="'+x+'" y="'+(height-bottom+19)+'">'+date(time)+'</text>');
    }
    const current=left+step*(now-first)/interval;
    if(current>=left&&current<=width-right) svg+='<line class="analysis-today" x1="'+current+'" x2="'+current+'" y1="'+top+'" y2="'+(height-bottom)+'"/>';
    return legend(keys)+'<svg class="analysis-plot" viewBox="0 0 '+width+' '+height+'" role="img" aria-label="Events by week"><g class="analysis-axis">'+
      svg+labels.join('')+'</g></svg>';
  }

  function eventsPanel(container, report, context) {
    const all=report.events||[], regions = {'all':'All locations'};
    for (const name of [...new Set(all.map(row=>row.country).filter(Boolean))].sort()) regions[name]=name;
    if(!Object.hasOwn(regions,state.eventRegion)) state.eventRegion='all';
    const query=state.eventQuery.trim().toLowerCase();
    const events=all.filter(row=>(state.eventTier==='all'||row.bucket===state.eventTier)&&
      (state.eventRegion==='all'||row.country===state.eventRegion)&&
      (!query||[row.name,row.region,row.country,row.sku].some(value=>String(value||'').toLowerCase().includes(query))));
    const played=events.filter(row=>row.qualificationMatches>0);
    const rated=events.filter(row=>Number.isFinite(row.strength));
    const strongest=[...rated].sort((a,b)=>b.strength-a.strength)[0];
    const later=events.filter(row=>Date.parse(row.date)>Date.now());
    const sorted = [...played].filter(row=>Number.isFinite(row[state.eventSort]))
      .sort((a,b)=>b[state.eventSort]-a[state.eventSort]||a.name.localeCompare(b.name));
    const tiers=['championship','signature','local'].map(category=>{
      const rows=rated.filter(row=>row.bucket===category).sort((a,b)=>a.strength-b.strength);
      if (!rows.length) return '';
      const low=rows[0].strength, high=rows.at(-1).strength, center=median(rows.map(row=>row.strength));
      return '<div class="analysis-range"><span>'+titleTier[category]+' <small>'+fmt(rows.length)+'</small></span>'+
        '<i style="--start:'+low+'%;--finish:'+high+'%;--median:'+center+'%;--range-color:'+colors[category]+'"><b></b></i><strong>'+
        fmt(center)+'</strong></div>';
    }).join('');
    const board = sorted.length ? '<div class="table-wrap analysis-event-table"><table><thead><tr>'+
      ['Rank','Event','Field strength','Teams rated','Qualifications','Avg score','Median margin','Ties'].map(name=>'<th scope="col">'+name+'</th>').join('')+
      '</tr></thead><tbody>'+sorted.slice(0,state.eventLimit).map((row,i)=>{
        const link=context.eventHref(row.sku);
        return '<tr><td>'+(i+1)+'</td><td><a href="'+e(link)+'">'+e(row.name)+'</a><small>'+e([date(row.date),row.region||row.country,row.tier].filter(Boolean).join(' · '))+'</small></td>'+
          '<td>'+fmt(row.strength)+'</td><td>'+fmt(row.ratedTeams)+' / '+fmt(row.teams)+'</td><td>'+fmt(row.qualificationMatches)+'</td>'+
          '<td>'+fmt(row.averageScore)+'</td><td>'+fmt(row.medianMargin)+'</td><td>'+fmt(row.ties)+'</td></tr>';
      }).join('')+'</tbody></table></div>'+
      (sorted.length>state.eventLimit?'<button class="analysis-more" type="button" data-more-events>Show 20 more</button>':'') :
      empty('No events have posted data for this sort and selection.');
    container.innerHTML = '<div class="analysis-controls analysis-event-controls"><label>Find an event<input data-insight-option="eventQuery" value="'+e(state.eventQuery)+'" placeholder="Event name, region or code"></label>'+
      select('Event level','eventTier',{all:'All levels',championship:'Championship',signature:'Signature',local:'Other'},state.eventTier)+
      select('Location','eventRegion',regions,state.eventRegion)+'</div>'+
      '<div class="analysis-summary">'+stat('Events',fmt(events.length),fmt(later.length)+' upcoming')+
      stat('Events with results',fmt(played.length),fmt(played.reduce((n,row)=>n+row.qualificationMatches,0))+' qualifications')+
      stat('Median field size',fmt(median(played.map(row=>row.teams))),'Teams with scored matches')+
      stat('Highest field strength',fmt(strongest?.strength),strongest?.name||'No rated fields')+'</div>'+
      '<div class="analysis-grid">'+card('Events by week','Each bar separates the event levels and scheduled events.',timeline(events))+
      card('Field strength by event level','Range and median for fields with enough pre-event results.',
        tiers?'<div class="analysis-ranges">'+tiers+'<p class="analysis-scale"><span>0</span><span>50</span><span>100</span></p></div>':empty('No rated fields.'))+
      card('Field strength vs. size','Does a larger event draw a stronger field?','<div data-event-plot></div>')+
      card('Qualification scoring vs. margin','Compare typical scoring with how close the matches were.','<div data-margin-plot></div>')+'</div>'+
      card('Event difficulty rankings','Field strength is a season percentile based on teams’ pre-event OpenSkill. It uses 65% field mean and 35% upper quartile. A field needs at least four teams with four prior rated matches and at least 25% coverage.',
        '<div class="analysis-controls">'+select('Sort by','eventSort',eventSorts,state.eventSort)+'</div>'+board);
    const point = (row,x,y) => ({x,y,label:row.name,href:context.eventHref(row.sku),category:row.bucket,
      extra:row.ratedTeams+'/'+row.teams+' rated teams'});
    addScatter(container.querySelector('[data-event-plot]'),rated.map(row=>point(row,row.teams,row.strength)),['Field size','Field strength'],{zeroY:true});
    addScatter(container.querySelector('[data-margin-plot]'),played.filter(row=>Number.isFinite(row.averageScore)&&Number.isFinite(row.medianMargin))
      .map(row=>point(row,row.averageScore,row.medianMargin)),['Average alliance score','Median score margin']);
  }

  function render(container, mode, context) {
    if (mode==='overview') return overview(container,context);
    if (mode==='correlations') correlations(container,context);
    else if (mode==='events') {
      const renderEvents=report=>{
        if (container.isConnected) eventsPanel(container,report,context);
      };
      const cached=reports.get(context.season);
      if (cached?.events) renderEvents(cached);
      else {
        container.innerHTML=empty('Loading season events and field ratings…');
        const request=cached||context.load();
        reports.set(context.season,request);
        request.then(report=>{
          reports.set(context.season,report);
          renderEvents(report);
        }).catch(()=>{
          reports.delete(context.season);
          if(container.isConnected) container.innerHTML=empty('Event analysis is temporarily unavailable.')+
            '<button type="button" data-events-retry>Retry</button>';
        });
      }
    }
    container.onchange=event=>{
      const key=event.target.dataset.insightOption;
      if (!Object.hasOwn(state,key)) return;
      state[key]=event.target.value;
      render(container,mode,context);
      container.querySelector('[data-insight-option="'+key+'"]')?.focus({preventScroll:true});
    };
    container.onclick=event=>{
      const pair=event.target.closest('[data-pair]')?.dataset.pair;
      if(pair) {
        [state.x,state.y]=pair.split(':');
        render(container,mode,context);
        container.querySelector('[data-insight-option=x]')?.focus();
      } else if (event.target.closest('[data-more-events]')) {
        state.eventLimit+=20;
        render(container,mode,context);
        container.querySelector('[data-more-events]')?.focus({preventScroll:true});
      } else if(event.target.closest('[data-events-retry]')) render(container,mode,context);
    };
  }

  function teamTrends(container, teams, load) {
    const title='OpenSkill across events';
    container.innerHTML=card(title,'',empty('Loading rating history…'));
    Promise.all(teams.map((team,index)=>{
      const key=(container.dataset.season||'')+':'+team;
      let history=histories.get(key);
      if (!history) {
        history=load(team).then(payload=>{
          if (payload.loading) histories.delete(key);
          return payload.events||[];
        }).catch(()=>{histories.delete(key);return [];});
        histories.set(key,history);
      }
      return history.then(events=>({team, color:['#4b80cb','#178d81','#b97b39','#a568bd'][index],
        points:events.flatMap(row=>{
          const time=Date.parse(row.date);
          return Number.isFinite(time)&&Number.isFinite(row.rating) ? [{time,value:row.rating,name:row.name,rank:row.rank}] : [];
        }).sort((a,b)=>a.time-b.time)}));
    })).then(series=>{
      if (!container.isConnected) return;
      const points=series.flatMap(s=>s.points);
      if (!points.length) {
        container.innerHTML=card(title,'',empty('Rating histories are unavailable for the selected teams.'));
        return;
      }
      const times=[...new Set(points.map(p=>p.time))].sort((a,b)=>a-b);
      const lo=times[0], hi=times.at(-1);
      const scale=axis(points.map(p=>p.value));
      const x=value=>left+(hi===lo ? plotWidth/2 : plotWidth*(value-lo)/(hi-lo));
      const y=value=>top+plotHeight*(scale.max-value)/(scale.max-scale.min);
      const guides=scale.values.map(value=>'<line x1="'+left+'" x2="'+(width-right)+'" y1="'+y(value)+'" y2="'+y(value)+'"/>'+
        '<text x="'+(left-8)+'" y="'+(y(value)+4)+'" text-anchor="end">'+fmt(value)+'</text>').join('')+
        times.filter((_,index)=>index%Math.max(1,Math.ceil(times.length/6))===0)
          .map(time=>'<text x="'+x(time)+'" y="'+(height-bottom+20)+'" text-anchor="middle">'+date(time)+'</text>').join('');
      const traces=series.map(({team,color,points})=>'<polyline fill="none" stroke="'+color+'" stroke-width="2" points="'+
        points.map(p=>x(p.time)+','+y(p.value)).join(' ')+'"/>'+points.map(p=>
        '<circle r="4" cx="'+x(p.time)+'" cy="'+y(p.value)+'" fill="'+color+'"><title>'+e([team,p.name,date(p.time),fmt(p.value),
          p.rank?'rank #'+p.rank:''].filter(Boolean).join(' · '))+'</title></circle>').join('')).join('');
      const key='<div class="analysis-legend">'+series.map(({team,color})=>'<span><i style="--dot:'+color+'"></i>'+e(team)+'</span>').join('')+'</div>';
      const table='<details><summary>Event ratings table</summary><div class="analysis-matrix-wrap"><table><thead><tr>'+
        '<th scope="col">Team</th><th scope="col">Date</th><th scope="col">Event</th><th scope="col">OpenSkill</th><th scope="col">Rank</th>'+
        '</tr></thead><tbody>'+series.flatMap(({team,points})=>points.map(p=>'<tr><td>'+e(team)+'</td><td>'+date(p.time)+
          '</td><td>'+e(p.name)+'</td><td>'+fmt(p.value)+'</td><td>'+fmt(p.rank)+'</td></tr>')).join('')+'</tbody></table></div></details>';
      container.innerHTML=card(title,'Ratings after each event, based on results available at that time.',key+
        '<svg class="analysis-plot" viewBox="0 0 '+width+' '+height+'" role="img" aria-label="OpenSkill ratings over time">'+
        '<g class="analysis-axis">'+guides+'</g>'+traces+'</svg>'+table);
    });
  }
  window.solarInsights={render,teamTrends};
})();
