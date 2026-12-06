const calendarDay=d=>Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/86400000;
export function activityLabel(timestamp,now=new Date()){
  if(!timestamp)return '不活跃';
  const days=calendarDay(now)-calendarDay(new Date(timestamp));
  if(days===0)return '当天活跃';
  if(days>0&&days<=3)return '3天内活跃';
  if(days>3&&days<=7)return '7天内活跃';
  if(days>7&&days<=15)return '15天内活跃';
  return '不活跃';
}
