# Studio follow-up · scene groups and navigation

Separate from the agent harness work. No implementation here.

In Saint-Louis revision 34, 58 collections and 19 regions appeared above
every sidebar tab, including Refs. Thirteen keep-clear volumes can be
empty by design. The inspector buries assemblies among clearance rules.
Its Focus action exits Walk and Fly, even though frameBounds already
supports turning in place. A group selection carries overall bounds and a
queryable ID, leaving individual members hard to identify.

- Move the searchable hierarchy into Scene. Keep constraints collapsed
  separately. Show member counts, purpose and empty regions clearly.
- Preserve the distinction between collections that follow placements and
  fixed regions that include fully contained placements. Keep-clear uses
  occupied voxel intrusion, even for partially overlapping placements.
- Show the individual members on hover or selection and the volume of a
  region. Keep large collections responsive. Select should attach the
  group to chat without moving the camera.
- Use Frame in Orbit, Look at in Walk and Fly, and an explicit action to
  switch to an orbit overview. Preserve the viewpoint and review scope.
- Test with the planting hierarchy, empty carriageways, pending group
  changes and the cathedral assembly (no dedicated collection at r34).
  Check selection after edits, review, undo and switching tabs. Measure
  input latency and frame time on large groups.
