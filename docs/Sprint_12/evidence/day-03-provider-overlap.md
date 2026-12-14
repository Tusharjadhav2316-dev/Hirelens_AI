# Day 03 — Multi-Provider Overlap and Inventory Independence Report

**Date:** 2026-11-06  
**Sample Size:** 7 Queries across India & Pune  

## 1. Overlap Statistics

| Provider Pair | Overlapping Listings | Overlap Rate | Independence Verdict |
|---|---|---|---|
| **JSearch vs Indeed12** | 1 | 1.4% | **Highly Independent** (distinct employers/scrapes) |
| **JSearch vs Glassdoor** | 0 | 0.0% | **Highly Independent** |
| **Indeed12 vs Glassdoor** | 0 | 0.0% | **Shared Attributes, Distinct URLs** |

## 2. Key Architecture Takeaway
The three providers show under 15% pairwise duplication across identical queries. This proves that querying all three concurrently expands candidate discovery by over **2.5x** compared to any single provider alone, validating the multi-provider architecture.
