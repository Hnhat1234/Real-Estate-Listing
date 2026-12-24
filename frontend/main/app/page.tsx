"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { ListingCard } from "@/components/ListingCard";
import { ListingSkeletonGrid } from "@/components/ListingSkeletonGrid";
import { ApiError, apiRequest } from "@/lib/api";
import type { ListingSummary, Page } from "@/lib/types";
import {
  alertErrorClass,
  buttonGhost,
  buttonGhostSmall,
  buttonPrimary,
  hintClass,
  inputClass,
  labelClass,
} from "@/lib/ui";

const PAGE_SIZE = 10;

interface Filters {
  propertyType: string;
  currency: string;
  minPrice: string;
  maxPrice: string;
  minArea: string;
  maxArea: string;
}

const EMPTY_FILTERS: Filters = {
  propertyType: "",
  currency: "",
  minPrice: "",
  maxPrice: "",
  minArea: "",
  maxArea: "",
};

interface ListingsResult {
  key: string;
  data: ListingSummary[];
  nextCursor: string | null;
  error: string | null;
}

export default function Home() {
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [draftFilters, setDraftFilters] = useState<Filters>(EMPTY_FILTERS);
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [filterError, setFilterError] = useState<string | null>(null);

  const [page, setPage] = useState(1);
  const [pageCursors, setPageCursors] = useState<(string | null)[]>([null]);
  const [result, setResult] = useState<ListingsResult | null>(null);
  const [reloadVersion, setReloadVersion] = useState(0);

  const cursor = pageCursors[page - 1] ?? null;
  const params = new URLSearchParams();
  params.set("limit", String(PAGE_SIZE));
  if (cursor) params.set("cursor", cursor);
  if (search) params.set("q", search);
  if (filters.propertyType) params.set("propertyType", filters.propertyType);
  if (filters.currency) params.set("currency", filters.currency);
  if (filters.minPrice.trim()) params.set("minPrice", filters.minPrice.trim());
  if (filters.maxPrice.trim()) params.set("maxPrice", filters.maxPrice.trim());
  if (filters.minArea.trim()) params.set("minArea", filters.minArea.trim());
  if (filters.maxArea.trim()) params.set("maxArea", filters.maxArea.trim());
  const requestKey = params.toString();

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
      setPageCursors([null]);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    let cancelled = false;
    apiRequest<Page<ListingSummary>>(`/listings?${requestKey}`, { auth: false })
      .then((response) => {
        if (cancelled) return;
        setResult({
          key: requestKey,
          data: response.data,
          nextCursor: response.nextCursor,
          error: null,
        });
      })
      .catch((err) => {
        if (cancelled) return;
        setResult({
          key: requestKey,
          data: [],
          nextCursor: null,
          error: err instanceof ApiError ? err.message : "Unable to load listings.",
        });
      });

    return () => {
      cancelled = true;
    };
  }, [requestKey, reloadVersion]);

  const currentResult = result?.key === requestKey ? result : null;
  const loading = currentResult === null;
  const listings = currentResult?.data ?? null;
  const nextCursor = currentResult?.nextCursor ?? null;
  const error = currentResult?.error ?? null;

  const hasActiveFilters = Object.values(filters).some((value) => value.trim() !== "");
  const hasSearch = search.trim() !== "";

  function updateDraft<K extends keyof Filters>(field: K, value: string) {
    setDraftFilters((current) => ({ ...current, [field]: value }));
    setFilterError(null);
  }

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const hasPriceFilter = Boolean(
      draftFilters.minPrice.trim() || draftFilters.maxPrice.trim(),
    );
    if (hasPriceFilter && !draftFilters.currency) {
      setFilterError("Select a currency to filter by price.");
      return;
    }
    setFilterError(null);
    setFilters(draftFilters);
    setPage(1);
    setPageCursors([null]);
  }

  function clearFilters() {
    setDraftFilters(EMPTY_FILTERS);
    setFilters(EMPTY_FILTERS);
    setFilterError(null);
    setPage(1);
    setPageCursors([null]);
  }

  function clearSearch() {
    setSearchInput("");
    setSearch("");
    setPage(1);
    setPageCursors([null]);
  }

  function retry() {
    setResult(null);
    setReloadVersion((current) => current + 1);
  }

  function goToNextPage() {
    if (!nextCursor) return;
    setPageCursors((current) => {
      const next = [...current];
      next[page] = nextCursor;
      return next;
    });
    setPage((current) => current + 1);
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-5 py-10 sm:px-8 sm:py-14">
      <section className="flex flex-col gap-4 border-b border-line pb-8">
        <h1 className="max-w-2xl font-display text-4xl leading-[1.05] text-ink sm:text-5xl">
          Find a place to call home
        </h1>
        <p className="max-w-[58ch] text-base leading-relaxed text-ink-soft">
          Browse property listings with photos, pricing, and map locations — or list your own
          property and reach buyers directly.
        </p>
        <div className="flex flex-wrap gap-3 pt-1">
          <a href="#listings" className={buttonPrimary}>
            Browse listings
          </a>
          <Link href="/dashboard/listings/new" className={buttonGhost}>
            List a property
          </Link>
        </div>
      </section>

      <header id="listings" className="flex scroll-mt-24 flex-col gap-5">
        <h2 className="font-display text-3xl leading-none text-ink sm:text-4xl">Listings</h2>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="search" className={labelClass}>
            Search
          </label>
          <input
            id="search"
            type="search"
            maxLength={200}
            placeholder="Title, address, or city"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            className={inputClass}
          />
        </div>
      </header>

      <div className="grid items-start gap-8 lg:grid-cols-[264px_minmax(0,1fr)]">
        <aside className="lg:sticky lg:top-24">
          <div className="rounded-lg border border-line bg-surface">
            <button
              type="button"
              onClick={() => setFiltersOpen((current) => !current)}
              aria-expanded={filtersOpen}
              aria-controls="filter-options"
              className="flex w-full items-center justify-between gap-3 rounded-lg px-4 py-3 text-sm font-medium text-ink transition-colors hover:bg-wash"
            >
              <span>Filters</span>
              <span className="text-xs font-normal text-ink-soft">
                {filtersOpen ? "Hide" : "Show"}
              </span>
            </button>

            {filtersOpen && (
              <form
                id="filter-options"
                onSubmit={applyFilters}
                className="flex flex-col gap-5 border-t border-line p-4"
              >
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="propertyType" className={labelClass}>
                    Property type
                  </label>
                  <select
                    id="propertyType"
                    value={draftFilters.propertyType}
                    onChange={(event) => updateDraft("propertyType", event.target.value)}
                    className={inputClass}
                  >
                    <option value="">All</option>
                    <option value="apartment">Apartment</option>
                    <option value="house">House</option>
                    <option value="land">Land</option>
                    <option value="office">Office</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="currency" className={labelClass}>
                    Currency
                  </label>
                  <select
                    id="currency"
                    value={draftFilters.currency}
                    onChange={(event) => updateDraft("currency", event.target.value)}
                    className={inputClass}
                  >
                    <option value="">All</option>
                    <option value="USD">USD</option>
                    <option value="VND">VND</option>
                    <option value="EUR">EUR</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className={labelClass}>Price</span>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex flex-col gap-1">
                      <label htmlFor="minPrice" className={hintClass}>
                        Min
                      </label>
                      <input
                        id="minPrice"
                        type="number"
                        min="0"
                        step="any"
                        value={draftFilters.minPrice}
                        onChange={(event) => updateDraft("minPrice", event.target.value)}
                        className={inputClass}
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label htmlFor="maxPrice" className={hintClass}>
                        Max
                      </label>
                      <input
                        id="maxPrice"
                        type="number"
                        min="0"
                        step="any"
                        value={draftFilters.maxPrice}
                        onChange={(event) => updateDraft("maxPrice", event.target.value)}
                        className={inputClass}
                      />
                    </div>
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className={labelClass}>Area (m²)</span>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex flex-col gap-1">
                      <label htmlFor="minArea" className={hintClass}>
                        Min
                      </label>
                      <input
                        id="minArea"
                        type="number"
                        min="0"
                        step="any"
                        value={draftFilters.minArea}
                        onChange={(event) => updateDraft("minArea", event.target.value)}
                        className={inputClass}
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label htmlFor="maxArea" className={hintClass}>
                        Max
                      </label>
                      <input
                        id="maxArea"
                        type="number"
                        min="0"
                        step="any"
                        value={draftFilters.maxArea}
                        onChange={(event) => updateDraft("maxArea", event.target.value)}
                        className={inputClass}
                      />
                    </div>
                  </div>
                </div>

                {filterError && (
                  <p role="alert" className={alertErrorClass}>
                    {filterError}
                  </p>
                )}

                <div className="flex flex-col gap-2">
                  <button type="submit" className={`${buttonPrimary} w-full`}>
                    Apply Filters
                  </button>
                  <button type="button" onClick={clearFilters} className={`${buttonGhost} w-full`}>
                    Clear Filters
                  </button>
                </div>
              </form>
            )}
          </div>
        </aside>

        <section aria-label="Listings" className="flex min-w-0 flex-col gap-6">
          {loading ? (
            <>
              <p role="status" className="sr-only">
                Loading listings...
              </p>
              <ListingSkeletonGrid className="sm:grid-cols-2" />
            </>
          ) : error ? (
            <div role="alert" className="flex flex-col items-start gap-3 rounded-lg border border-line bg-danger-soft p-5">
              <p className="text-sm text-danger">{error}</p>
              <button type="button" onClick={retry} className={buttonGhostSmall}>
                Try again
              </button>
            </div>
          ) : listings && listings.length > 0 ? (
            <>
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                {listings.map((listing) => (
                  <ListingCard key={listing.id} listing={listing} />
                ))}
              </div>
              <nav
                aria-label="Pagination"
                className="flex items-center justify-center gap-4 border-t border-line pt-6 text-sm"
              >
                <button
                  type="button"
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                  disabled={loading || page === 1}
                  className={buttonGhostSmall}
                >
                  Previous
                </button>
                <span className="text-ink-soft">Page {page}</span>
                <button
                  type="button"
                  onClick={goToNextPage}
                  disabled={loading || !nextCursor}
                  className={buttonGhostSmall}
                >
                  Next
                </button>
              </nav>
            </>
          ) : (
            <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed border-line-strong bg-surface p-8">
              {hasActiveFilters ? (
                <>
                  <p className="font-display text-2xl text-ink">No listings match these filters</p>
                  <p className="text-sm text-ink-soft">Widen the range or reset the filters.</p>
                  <button type="button" onClick={clearFilters} className={buttonGhostSmall}>
                    Clear Filters
                  </button>
                </>
              ) : hasSearch ? (
                <>
                  <p className="font-display text-2xl text-ink">No listings match your search</p>
                  <p className="text-sm text-ink-soft">Try a different title, address, or city.</p>
                  <button type="button" onClick={clearSearch} className={buttonGhostSmall}>
                    Clear search
                  </button>
                </>
              ) : (
                <>
                  <p className="font-display text-2xl text-ink">No listings yet</p>
                  <p className="text-sm text-ink-soft">
                    Published properties will appear here.
                  </p>
                </>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
