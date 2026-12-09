-- Run ONLY against disposable PostgreSQL; no customer data.
\set ON_ERROR_STOP on
-- Demonstrate NOT VALID historical violation and cross-tenant failure semantics independently.
begin;
create temp table w21_parent(org integer,id integer,primary key(org,id));
create temp table w21_child(org integer,parent_id integer);
insert into w21_parent values(1,10),(2,20);
insert into w21_child values(1,10),(1,20),(1,99),(1,null);
alter table w21_child add constraint w21_fixture_fk foreign key(org,parent_id) references w21_parent(org,id) not valid;
do $test$
begin
  begin
    alter table w21_child validate constraint w21_fixture_fk;
    raise exception 'W21 fixture unexpectedly validated orphan rows';
  exception when foreign_key_violation then null;
  end;
  if (select count(*) from w21_child)<>4 then raise exception 'W21 orphan rows not preserved'; end if;
  begin
    insert into w21_child values(1,20);
    raise exception 'W21 new cross-tenant relation allowed';
  exception when foreign_key_violation then null;
  end;
  begin
    insert into w21_child values(1,99);
    raise exception 'W21 new orphan allowed';
  exception when foreign_key_violation then null;
  end;
  insert into w21_child values(2,20),(2,null);
  raise notice 'W21 PASS synthetic negative, null exemption, valid relation and historical-row preservation';
end $test$;
rollback;
-- Validate the nine actual installed-schema FKs, and assert repeat execution is safe.
\ir ../w21-validate-tenant-fks.sql
\ir ../w21-validate-tenant-fks.sql
