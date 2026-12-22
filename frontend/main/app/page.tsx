"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ListingCard } from "@/components/ListingCard";
import { ApiError, apiRequest } from "@/lib/api";
import type { ListingSummary, Page } from "@/lib/types";

const PAGE_SIZE = 10;
const labelClass = "text-sm font-medium";
const smallLabelClass = "text-xs text-zinc-500 dark:text-zinc-400";
const inputClass =
  "w-full rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950";
const optionCardClass =
  "flex flex-col gap-2 rounded-md border border-zinc-200 p-3 dark:border-zinc-800";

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
  }, [requestKey]);

  const currentResult = result?.key === requestKey ? result : null;
  const loading = currentResult === null;
  const listings = currentResult?.data ?? null;
  const nextCursor = currentResult?.nextCursor ?? null;
  const error = currentResult?.error ?? null;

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
    <div className="mx-auto flex max-w-5xl flex-col gap-6 px-6 py-12">
      <h1 className="text-2xl font-semibold">Listings</h1>

      <div className="flex flex-col gap-4 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
        <div className="flex flex-col gap-1">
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

        <div className="rounded-md border border-zinc-200 dark:border-zinc-800">
          <button
            type="button"
            onClick={() => setFiltersOpen((current) => !current)}
            aria-expanded={filtersOpen}
            aria-controls="filter-options"
            className="flex w-full items-center justify-between px-4 py-3 text-sm font-medium hover:bg-zinc-50 dark:hover:bg-zinc-900"
          >
            <span>Filters</span>
            <span className="text-zinc-500 dark:text-zinc-400">
              {filtersOpen ? "Hide" : "Show"}
            </span>
          </button>

          {filtersOpen && (
            <form
              id="filter-options"
              onSubmit={applyFilters}
              className="flex flex-col gap-4 border-t border-zinc-200 p-4 dark:border-zinc-800"
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className={optionCardClass}>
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

                <div className={optionCardClass}>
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

                <div className={optionCardClass}>
                  <span className={labelClass}>Price</span>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex flex-col gap-1">
                      <label htmlFor="minPrice" className={smallLabelClass}>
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
                      <label htmlFor="maxPrice" className={smallLabelClass}>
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

                <div className={optionCardClass}>
                  <span className={labelClass}>Area (m²)</span>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex flex-col gap-1">
                      <label htmlFor="minArea" className={smallLabelClass}>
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
                      <label htmlFor="maxArea" className={smallLabelClass}>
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
              </div>

              {filterError && (
                <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                  {filterError}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={clearFilters}
                  className="rounded-md border border-zinc-300 px-3 py-2 text-sm hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900"
                >
                  Clear Filters
                </button>
                <button
                  type="submit"
                  className="rounded-md bg-zinc-900 px-3 py-2 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-white dark:text-black dark:hover:bg-zinc-200"
                >
                  Apply Filters
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {loading ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">Loading listings...</p>
      ) : error ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : listings && listings.length > 0 ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {listings.map((listing) => (
              <ListingCard key={listing.id} listing={listing} />
            ))}
          </div>
          <nav
            aria-label="Pagination"
            className="flex items-center justify-center gap-2 text-sm"
          >
            <button
              type="button"
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              disabled={loading || page === 1}
              className="rounded-md border border-zinc-300 px-3 py-1 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-900"
            >
              Previous
            </button>
            <span className="px-2 py-1 text-zinc-500 dark:text-zinc-400">Page {page}</span>
            <button
              type="button"
              onClick={goToNextPage}
              disabled={loading || !nextCursor}
              className="rounded-md border border-zinc-300 px-3 py-1 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-900"
            >
              Next
            </button>
          </nav>
        </>
      ) : (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">No listings found.</p>
      )}
    </div>
  );
}
