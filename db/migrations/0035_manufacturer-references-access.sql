-- Specialists add and approve references; rows are never deleted, and specs never change.
alter table signal_desk.manufacturer_references enable row level security;
revoke all on signal_desk.manufacturer_references from public;
grant select, insert, update on signal_desk.manufacturer_references to signal_desk_runtime;
create policy server_access on signal_desk.manufacturer_references to signal_desk_runtime
  using (true) with check (true);
alter table signal_desk.manufacturer_references
  add constraint manufacturer_references_opportunity_fk
  foreign key (opportunity_id) references signal_desk.opportunities(id) on delete cascade;
alter table signal_desk.manufacturer_references
  add constraint manufacturer_references_permission_check
  check (permission in ('synthetic','permissioned'));
alter table signal_desk.manufacturer_references
  add constraint manufacturer_references_approval_check
  check ((approved_at is null) = (approved_by is null)
    and (approved_at is null or (make is not null and model is not null
      and year is not null and build is not null)));
create index manufacturer_references_opportunity
  on signal_desk.manufacturer_references(opportunity_id, created_at);
