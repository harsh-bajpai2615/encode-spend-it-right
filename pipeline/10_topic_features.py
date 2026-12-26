"""Adds what was known about each topic, and about the creator on that topic, before a post went live."""
import sys, time
import duckdb
t0 = time.time()
s = "_try" if "try" in sys.argv else ""
c = duckdb.connect("work/topic.duckdb")
c.execute("set memory_limit='7GB'; set threads=6; set temp_directory='work/tmp'; attach 'work/model.duckdb' as m (read_only)")
c.execute(f"""create or replace table pt as select a.*,b.topic,b.sim from m.past a join 'work/post_topic{s}.parquet' b on a.display_id=b.id where b.sim>.45""")
# lift = how a post did against the creator's own usual level at that time
c.execute("create or replace table lifted as select display_id,channel,topic,up,y-med lift,react from pt where n_past>=5")
c.execute("""create or replace table ct as select display_id, count(*) over w tn, avg(lift) over w tlift from (select * from lifted)
 window w as (partition by channel,topic order by up range between interval 240 days preceding and interval 30 days preceding)""")
c.execute("""create or replace table day as select topic,up::date d,count(*) posts,sum(greatest(least(lift,3),-3)) lift from lifted group by 1,2""")
c.execute("""create or replace table cal as select topic,d from (select distinct topic from day), (select unnest(generate_series(date '2018-02-01',date '2019-08-31',interval 1 day))::date d)""")
c.execute("""create or replace table td as with x as (select topic,d,coalesce(posts,0) posts,coalesce(lift,0) lift from cal left join day using(topic,d)),
 a as (select d,sum(posts) all_posts from x group by 1), x2 as (select x.*,all_posts from x join a using(d))
 select topic,d,
  sum(posts) over (w rows between 28 preceding and 1 preceding) p28, sum(posts) over (w rows between 56 preceding and 29 preceding) p56, sum(posts) over (w rows between 84 preceding and 57 preceding) p84,
  sum(all_posts) over (w rows between 28 preceding and 1 preceding) a28, sum(all_posts) over (w rows between 56 preceding and 29 preceding) a56, sum(all_posts) over (w rows between 84 preceding and 57 preceding) a84,
  sum(lift) over (w rows between 57 preceding and 30 preceding)/(sum(posts) over (w rows between 57 preceding and 30 preceding)+20) l1,
  sum(lift) over (w rows between 120 preceding and 58 preceding)/(sum(posts) over (w rows between 120 preceding and 58 preceding)+20) l2,
  sum(lift) over (w rows between current row and 27 following)/(sum(posts) over (w rows between current row and 27 following)+20) next_lift,
  sum(posts) over (w rows between current row and 27 following) next_posts, sum(all_posts) over (w rows between current row and 27 following) next_all
 from x2 window w as (partition by topic order by d)""")
c.execute("""create or replace table ff as select f.*, b.topic, b.sim, coalesce(ct.tn,0) tn, coalesce(ct.tlift*ct.tn/(ct.tn+4),0) tlift,
  td.l1, td.l2, ln((td.p28+5)/(td.a28+5)*(td.a84+5)/(td.p84+5)) tgrow
 from m.f left join pt b on b.display_id=f.display_id left join ct on ct.display_id=f.display_id left join td on td.topic=b.topic and td.d=f.up::date""")
print(c.sql("select count(*) n,avg((topic is null)::int) no_topic,avg((tn>0)::int) seen_topic,avg((tn>=4)::int) seen4 from ff"))
print(c.sql("select corr(tlift,y-med) creator_topic, corr(l1,y-med) topic_now, corr(tgrow,y-med) topic_posts, corr(l2,y-med) older from ff where topic is not null"))
print(f"{time.time()-t0:.0f}s")
