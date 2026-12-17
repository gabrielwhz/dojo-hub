select jobname, schedule, active
from cron.job
order by jobname;

select j.jobname, d.status, d.return_message, d.start_time
from cron.job_run_details d
join cron.job j on j.jobid = d.jobid
order by d.start_time desc
limit 30;

select id, status_code, left(content::text, 200) as resposta, created
from net._http_response
order by created desc
limit 30;
