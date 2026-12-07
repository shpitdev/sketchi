# @sketchi/community-icons

Hand-drawn icons anyone publishes, stored apart from the curated catalog.

D1 rather than R2: publishing needs a unique hash for dedupe and a unique
slug, and the gallery needs newest-first pages and name search, which one
indexed table answers without maintaining a separate index object.

Diagrams name a community icon as `community/<slug>`. The icons app owns
writes; Studio acquires `CommunityIconStore` through `communityIconStoreLayer`
and reads with `getMany` and `search`.
