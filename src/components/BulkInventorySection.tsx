import { useState, useMemo, useEffect } from 'react';
import { Plus, Trash2, Edit2, Check, X, Filter, Search, Package2, ChevronsUpDown, ClipboardList, Archive, Stethoscope, ArrowRightLeft } from 'lucide-react';
import { Toggle } from '@/components/ui/toggle';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import {
  useInventory,
  useHerbs,
  useAddInventory,
  useUpdateInventory,
  useDeleteInventory,
  useUpdateHerb,
  useAddHerb,
  useBulkUpsert,
  getDisplayName,
  Herb,
  InventoryItem,
} from '@/hooks/useInventory';
import { useBulkBatches, useReceiveBulkBatch, BulkBatch } from '@/hooks/useBulkBatches';
import { HERB_LIST } from '@/lib/herbCorrection';
import { LB_OPTIONS, DEFAULT_LOW_THRESHOLD, formatLbs, calcBulkStatus } from '@/lib/bulkUnits';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { ArrowLeft } from 'lucide-react';
import { useActivityLog } from '@/contexts/ActivityLogContext';
import { HerbNameButton, useHerbDetail } from '@/components/HerbDetail';

// Compact subset shown as tap buttons in stock count mode
const STOCK_COUNT_OPTIONS = [0.25, 0.5, 1, 1.25, 1.5, 2, 3];
// Available per-herb low threshold options
const THRESHOLD_OPTIONS = [0, 0.25, 0.5] as const;
const NONE_VALUE = '__none__';

interface BulkInventorySectionProps {
  showBatchInfo?: boolean;
}

export function BulkInventorySection({ showBatchInfo = false }: BulkInventorySectionProps = {}) {
  const { data: inventory = [], isLoading } = useInventory('bulk');
  const { data: backstockInventory = [] } = useInventory('bulk_backstock');
  const { data: clinicBulkInventory = [] } = useInventory('bulk_clinic');
  const { data: herbs = [] } = useHerbs();
  const { data: bulkBatches = [] } = useBulkBatches();
  const addInventory = useAddInventory();
  const updateInventory = useUpdateInventory();
  const deleteInventory = useDeleteInventory();
  const updateHerb = useUpdateHerb();
  const addHerb = useAddHerb();
  const { openHerb } = useHerbDetail();
  const receiveBulkBatch = useReceiveBulkBatch();
  const { logActivity } = useActivityLog();

  // herb_id -> current available lot, for the batch-tracking badge
  const currentLotByHerbId = useMemo(() => {
    const map = new Map<string, BulkBatch>();
    for (const lot of bulkBatches) {
      if (lot.status === 'available') map.set(lot.herb_id, lot);
    }
    return map;
  }, [bulkBatches]);

  const [stockCountMode, setStockCountMode] = useState(false);
  const [clinicBulkMode, setClinicBulkMode] = useState(false);
  const [transferItem, setTransferItem] = useState<InventoryItem | null>(null);
  const [transferQty, setTransferQty] = useState(1);
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [selectedHerbId, setSelectedHerbId] = useState('');
  const [selectedQuantity, setSelectedQuantity] = useState(1);
  const [selectedBackstockQty, setSelectedBackstockQty] = useState<number | null>(null);
  const [selectedClinicBulkQty, setSelectedClinicBulkQty] = useState<number | null>(null);
  const [selectedNotes, setSelectedNotes] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editQuantity, setEditQuantity] = useState(1);
  const [editBackstockQty, setEditBackstockQty] = useState<number | null>(null);
  const [editClinicBulkQty, setEditClinicBulkQty] = useState<number | null>(null);
  const [editHerbName, setEditHerbName] = useState('');
  const [editCommonName, setEditCommonName] = useState('');
  const [editLatinName, setEditLatinName] = useState('');
  const [editPinyinName, setEditPinyinName] = useState('');
  const [editPreferredName, setEditPreferredName] = useState<'common' | 'latin' | 'pinyin' | null>(null);
  const [editLowThreshold, setEditLowThreshold] = useState<number>(DEFAULT_LOW_THRESHOLD);
  const [editNotes, setEditNotes] = useState('');
  const [showLowOnly, setShowLowOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [herbPickerOpen, setHerbPickerOpen] = useState(false);
  const [herbPickerSearch, setHerbPickerSearch] = useState('');

  // Build a lookup: herb_id → backstock inventory item
  const backstockByHerbId = useMemo(() => {
    const map = new Map<string, InventoryItem>();
    for (const item of backstockInventory) {
      map.set(item.herb_id, item);
    }
    return map;
  }, [backstockInventory]);

  // Build a lookup: herb_id → clinic bulk inventory item
  const clinicBulkByHerbId = useMemo(() => {
    const map = new Map<string, InventoryItem>();
    for (const item of clinicBulkInventory) {
      map.set(item.herb_id, item);
    }
    return map;
  }, [clinicBulkInventory]);

  const handleAdd = async () => {
    if (!selectedHerbId && !herbPickerSearch.trim()) return;

    try {
      // If no existing herb is selected but user typed a name, create a new herb first
      let resolvedHerbId = selectedHerbId;
      let createdHerbId: string | null = null;
      if (!resolvedHerbId && herbPickerSearch.trim()) {
        const newHerb = await addHerb.mutateAsync({ name: herbPickerSearch.trim() });
        resolvedHerbId = newHerb.id;
        createdHerbId = newHerb.id;
      }

      if (!resolvedHerbId) return;

      // Check if this herb already has a bulk record — if so, update it
      const existingBulk = inventory.find(i => i.herb_id === resolvedHerbId);
      const herbRecord = herbs.find(h => h.id === resolvedHerbId);
      const herbThreshold = herbRecord?.low_threshold_lb ?? DEFAULT_LOW_THRESHOLD;
      const bulkStatus = calcBulkStatus(selectedQuantity, herbThreshold);

      if (existingBulk) {
        await updateInventory.mutateAsync({
          id: existingBulk.id,
          status: bulkStatus,
          quantity: selectedQuantity,
          notes: selectedNotes || null,
        });
      } else {
        await addInventory.mutateAsync({
          herb_id: resolvedHerbId,
          location: 'bulk',
          status: bulkStatus,
          quantity: selectedQuantity,
          notes: selectedNotes || undefined,
        });
      }

      // Record this arrival as a new bulk lot — it becomes the source for
      // the next tincture batch started for this herb.
      await receiveBulkBatch.mutateAsync({ herb_id: resolvedHerbId });

      // Handle backstock
      if (selectedBackstockQty !== null) {
        const existingBackstock = backstockByHerbId.get(resolvedHerbId);
        const bsStatus = calcBulkStatus(selectedBackstockQty, DEFAULT_LOW_THRESHOLD);
        if (existingBackstock) {
          await updateInventory.mutateAsync({
            id: existingBackstock.id,
            status: bsStatus,
            quantity: selectedBackstockQty,
          });
        } else {
          await addInventory.mutateAsync({
            herb_id: resolvedHerbId,
            location: 'bulk_backstock',
            status: bsStatus,
            quantity: selectedBackstockQty,
          });
        }
      }

      // Handle clinic bulk
      if (selectedClinicBulkQty !== null) {
        const existingClinicBulk = clinicBulkByHerbId.get(resolvedHerbId);
        const cbStatus = calcBulkStatus(selectedClinicBulkQty, herbThreshold);
        if (existingClinicBulk) {
          await updateInventory.mutateAsync({
            id: existingClinicBulk.id,
            status: cbStatus,
            quantity: selectedClinicBulkQty,
          });
        } else {
          await addInventory.mutateAsync({
            herb_id: resolvedHerbId,
            location: 'bulk_clinic',
            status: cbStatus,
            quantity: selectedClinicBulkQty,
          });
        }
      }

      setSelectedHerbId('');
      setSelectedQuantity(1);
      setSelectedBackstockQty(null);
      setSelectedClinicBulkQty(null);
      setSelectedNotes('');
      setHerbPickerSearch('');
      setIsAddDialogOpen(false);
      toast.success(existingBulk ? 'Bulk inventory updated' : 'Herb added to bulk inventory');
      if (createdHerbId) openHerb(createdHerbId);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to save');
    }
  };

  const handleDialogClose = (open: boolean) => {
    setIsAddDialogOpen(open);
    if (!open) {
      setSelectedHerbId('');
      setSelectedQuantity(1);
      setSelectedBackstockQty(null);
      setSelectedClinicBulkQty(null);
      setSelectedNotes('');
      setHerbPickerSearch('');
    }
  };

  const handleUpdateItem = async (id: string, herbId: string, newHerbName: string) => {
    try {
      const currentHerb = herbs.find(h => h.id === herbId);
      if (currentHerb) {
        await updateHerb.mutateAsync({
          id: herbId,
          name: newHerbName.trim() || currentHerb.name,
          common_name: editCommonName.trim() || null,
          latin_name: editLatinName.trim() || null,
          pinyin_name: editPinyinName.trim() || null,
          preferred_name: editPreferredName,
        });
      }

      // Update bulk record using the herb's low threshold
      const status = calcBulkStatus(editQuantity, editLowThreshold);
      await updateInventory.mutateAsync({
        id,
        status,
        quantity: editQuantity,
        notes: editNotes || null,
      });

      // Handle backstock quantity (backstock uses default threshold)
      const existingBackstock = backstockByHerbId.get(herbId);
      if (editBackstockQty !== null) {
        if (existingBackstock) {
          await updateInventory.mutateAsync({
            id: existingBackstock.id,
            status: calcBulkStatus(editBackstockQty, DEFAULT_LOW_THRESHOLD),
            quantity: editBackstockQty,
          });
        } else {
          await addInventory.mutateAsync({
            herb_id: herbId,
            location: 'bulk_backstock',
            status: calcBulkStatus(editBackstockQty, DEFAULT_LOW_THRESHOLD),
            quantity: editBackstockQty,
          });
        }
      } else if (existingBackstock) {
        // "None" selected on a row that already exists — remove it rather than
        // silently leaving the old quantity in place while still reporting success.
        await deleteInventory.mutateAsync(existingBackstock.id);
      }

      // Handle clinic bulk quantity (uses the herb's own low threshold, same as main Bulk)
      const existingClinicBulk = clinicBulkByHerbId.get(herbId);
      if (editClinicBulkQty !== null) {
        if (existingClinicBulk) {
          await updateInventory.mutateAsync({
            id: existingClinicBulk.id,
            status: calcBulkStatus(editClinicBulkQty, editLowThreshold),
            quantity: editClinicBulkQty,
          });
        } else {
          await addInventory.mutateAsync({
            herb_id: herbId,
            location: 'bulk_clinic',
            status: calcBulkStatus(editClinicBulkQty, editLowThreshold),
            quantity: editClinicBulkQty,
          });
        }
      } else if (existingClinicBulk) {
        await deleteInventory.mutateAsync(existingClinicBulk.id);
      }

      setEditingId(null);
      toast.success('Saved');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to save changes');
    }
  };

  const handleDelete = async (id: string) => {
    const item = inventory.find(i => i.id === id);
    await deleteInventory.mutateAsync(id);
    if (item) {
      logActivity({
        type: 'remove',
        herb_id: item.herb_id,
        herbName: item.herbs ? getDisplayName(item.herbs) : 'Unknown',
        location: item.location,
        status: item.status,
        notes: item.notes,
        tincture_started_at: item.tincture_started_at,
        tincture_ready_at: item.tincture_ready_at,
        current_batch_id: item.current_batch_id,
      });
    }
  };

  const handleOpenTransfer = (item: InventoryItem) => {
    const maxQty = Number(item.quantity ?? 0);
    if (maxQty <= 0) return;
    setTransferItem(item);
    setTransferQty(Math.min(1, maxQty));
  };

  const handleTransferToClinic = async () => {
    if (!transferItem) return;
    const currentQty = Number(transferItem.quantity ?? 0);
    if (transferQty <= 0 || transferQty > currentQty) return;

    try {
      const herbThreshold = herbs.find(h => h.id === transferItem.herb_id)?.low_threshold_lb ?? DEFAULT_LOW_THRESHOLD;
      const newBulkQty = currentQty - transferQty;
      await updateInventory.mutateAsync({
        id: transferItem.id,
        quantity: newBulkQty,
        status: calcBulkStatus(newBulkQty, herbThreshold),
      });

      const existingClinic = clinicBulkByHerbId.get(transferItem.herb_id);
      const newClinicQty = (existingClinic ? Number(existingClinic.quantity ?? 0) : 0) + transferQty;
      const clinicStatus = calcBulkStatus(newClinicQty, herbThreshold);
      if (existingClinic) {
        await updateInventory.mutateAsync({ id: existingClinic.id, quantity: newClinicQty, status: clinicStatus });
      } else {
        await addInventory.mutateAsync({
          herb_id: transferItem.herb_id,
          location: 'bulk_clinic',
          quantity: newClinicQty,
          status: clinicStatus,
        });
      }

      toast.success(`Moved ${formatLbs(transferQty)} lb to Clinic Bulk`);
      setTransferItem(null);
      setTransferQty(1);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to move to Clinic Bulk');
    }
  };

  // Build lookup for existing bulk records by herb_id (for upsert logic)
  const bulkByHerbId = useMemo(() => {
    const map = new Map<string, InventoryItem>();
    for (const item of inventory) map.set(item.herb_id, item);
    return map;
  }, [inventory]);

  // Filter and sort: low stock first, then alphabetical
  const filteredInventory = useMemo(() => {
    return inventory
      .filter(item => {
        if (searchQuery) {
          const query = searchQuery.toLowerCase();
          const matchesSearch =
            item.herbs?.name?.toLowerCase().includes(query) ||
            item.herbs?.common_name?.toLowerCase().includes(query) ||
            item.herbs?.latin_name?.toLowerCase().includes(query) ||
            item.herbs?.pinyin_name?.toLowerCase().includes(query);
          if (!matchesSearch) return false;
        }
        if (showLowOnly) {
          const threshold = Number(item.herbs?.low_threshold_lb ?? DEFAULT_LOW_THRESHOLD);
          if (Number(item.quantity ?? 0) > threshold) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const qtyDiff = Number(a.quantity ?? 1) - Number(b.quantity ?? 1);
        if (qtyDiff !== 0) return qtyDiff;
        const nameA = a.herbs?.name?.toLowerCase() || '';
        const nameB = b.herbs?.name?.toLowerCase() || '';
        return nameA.localeCompare(nameB);
      });
  }, [inventory, searchQuery, showLowOnly]);

  const lowCount = inventory.filter(item => {
    const threshold = Number(item.herbs?.low_threshold_lb ?? DEFAULT_LOW_THRESHOLD);
    return Number(item.quantity ?? 0) <= threshold;
  }).length;
  const totalCount = inventory.length;

  const selectedHerb = herbs.find(h => h.id === selectedHerbId);
  const selectedHerbExistingBulk = selectedHerbId ? bulkByHerbId.get(selectedHerbId) : undefined;
  const selectedHerbExistingBackstock = selectedHerbId ? backstockByHerbId.get(selectedHerbId) : undefined;
  const selectedHerbExistingClinicBulk = selectedHerbId ? clinicBulkByHerbId.get(selectedHerbId) : undefined;

  if (stockCountMode) {
    return (
      <BulkStockCountView
        inventory={inventory}
        backstockInventory={backstockInventory}
        clinicBulkInventory={clinicBulkInventory}
        herbs={herbs}
        onExit={() => setStockCountMode(false)}
      />
    );
  }

  if (clinicBulkMode) {
    return (
      <ClinicBulkView
        clinicInventory={clinicBulkInventory}
        bulkInventory={inventory}
        herbs={herbs}
        onExit={() => setClinicBulkMode(false)}
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Header with stats */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-amber-500/10">
            <Package2 className="h-5 w-5 text-amber-600" />
          </div>
          <div>
            <h2 className="text-xl font-bold">Bulk Herb Inventory</h2>
            <p className="text-sm text-muted-foreground">
              {totalCount} herbs • {lowCount} low stock
            </p>
          </div>
        </div>
        <div className="flex gap-2 w-full sm:w-auto">
          <Button
            variant="outline"
            className="gap-2 flex-1 sm:flex-none"
            onClick={() => setClinicBulkMode(true)}
          >
            <Stethoscope className="h-4 w-4" />
            Clinic Bulk{clinicBulkInventory.length > 0 && ` (${clinicBulkInventory.length})`}
          </Button>
          <Button
            variant="outline"
            className="gap-2 flex-1 sm:flex-none"
            onClick={() => setStockCountMode(true)}
          >
            <ClipboardList className="h-4 w-4" />
            Stock Count
          </Button>
          <Dialog open={isAddDialogOpen} onOpenChange={handleDialogClose}>
            <DialogTrigger asChild>
              <Button className="gap-2 flex-1 sm:flex-none">
                <Plus className="h-4 w-4" />
                Add Herb
              </Button>
            </DialogTrigger>
            <DialogContent className="flex flex-col max-h-[90vh]">
              <DialogHeader className="shrink-0">
                <DialogTitle>Add to Bulk Inventory</DialogTitle>
              </DialogHeader>
              <div className="space-y-4 pt-4 overflow-y-auto pr-1">
                <div className="space-y-2">
                  <Label>Herb</Label>
                  <Popover open={herbPickerOpen} onOpenChange={setHerbPickerOpen}>
                    <PopoverTrigger asChild>
                      <Button
                        variant="outline"
                        role="combobox"
                        aria-expanded={herbPickerOpen}
                        className="w-full justify-between font-normal"
                      >
                        {selectedHerb
                          ? getDisplayName(selectedHerb)
                          : herbPickerSearch.trim()
                          ? `"${herbPickerSearch.trim()}" (new herb)`
                          : "Search or select an herb..."}
                        <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start" side="bottom">
                      <Command shouldFilter={false}>
                        <CommandInput
                          placeholder="Type to search or add new herb..."
                          value={herbPickerSearch}
                          onValueChange={(v) => {
                            setHerbPickerSearch(v);
                            // Clear selected herb when user edits the search
                            if (selectedHerbId) setSelectedHerbId('');
                          }}
                        />
                        <CommandList className="max-h-48 overflow-y-auto">
                          {(() => {
                            const q = herbPickerSearch.toLowerCase();
                            const filtered = herbs.filter(h =>
                              !q ||
                              h.name.toLowerCase().includes(q) ||
                              h.common_name?.toLowerCase().includes(q) ||
                              h.latin_name?.toLowerCase().includes(q) ||
                              h.pinyin_name?.toLowerCase().includes(q)
                            );
                            return (
                              <>
                                {filtered.length === 0 && !herbPickerSearch.trim() && (
                                  <CommandEmpty>No herbs found.</CommandEmpty>
                                )}
                                <CommandGroup>
                                  {filtered.map((herb) => {
                                    const existingBulk = bulkByHerbId.get(herb.id);
                                    return (
                                      <CommandItem
                                        key={herb.id}
                                        value={herb.id}
                                        onSelect={() => {
                                          setSelectedHerbId(herb.id);
                                          setHerbPickerSearch('');
                                          if (existingBulk) setSelectedQuantity(existingBulk.quantity ?? 1);
                                          setHerbPickerOpen(false);
                                        }}
                                      >
                                        <Check
                                          className={cn(
                                            "mr-2 h-4 w-4",
                                            selectedHerbId === herb.id ? "opacity-100" : "opacity-0"
                                          )}
                                        />
                                        {getDisplayName(herb)}
                                        {[herb.common_name, herb.latin_name, herb.pinyin_name]
                                          .filter((n): n is string => !!n && n !== getDisplayName(herb))
                                          .map((n, i) => (
                                            <span key={i} className="ml-1 text-muted-foreground text-xs">({n})</span>
                                          ))}
                                        {existingBulk && (
                                          <span className="ml-auto text-xs text-muted-foreground">{formatLbs(existingBulk.quantity ?? 1)} lb</span>
                                        )}
                                      </CommandItem>
                                    );
                                  })}
                                  {herbPickerSearch.trim() && filtered.every(h => h.name.toLowerCase() !== herbPickerSearch.toLowerCase()) && (
                                    <CommandItem
                                      value="__create__"
                                      onSelect={() => {
                                        setSelectedHerbId('');
                                        setHerbPickerOpen(false);
                                      }}
                                    >
                                      <Plus className="mr-2 h-4 w-4 text-primary" />
                                      <span>Create <strong>"{herbPickerSearch.trim()}"</strong> as new herb</span>
                                    </CommandItem>
                                  )}
                                </CommandGroup>
                              </>
                            );
                          })()}
                        </CommandList>
                      </Command>
                    </PopoverContent>
                  </Popover>
                </div>

                <div className="space-y-2">
                  <Label>Quantity (lbs)</Label>
                  <Select
                    value={String(selectedQuantity)}
                    onValueChange={(v) => setSelectedQuantity(Number(v))}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="0">Out (0 lb)</SelectItem>
                      {LB_OPTIONS.map(lb => (
                        <SelectItem key={lb} value={String(lb)}>
                          {formatLbs(lb)} lb
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label className="flex items-center gap-1.5">
                    <Archive className="h-3.5 w-3.5 text-blue-500" />
                    Backstock qty (lbs)
                    {selectedHerbExistingBackstock && (
                      <span className="text-xs text-muted-foreground font-normal ml-1">
                        (currently {formatLbs(selectedHerbExistingBackstock.quantity ?? 0)} lb)
                      </span>
                    )}
                  </Label>
                  <Select
                    value={selectedBackstockQty !== null ? String(selectedBackstockQty) : NONE_VALUE}
                    onValueChange={(v) => setSelectedBackstockQty(v === NONE_VALUE ? null : Number(v))}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE_VALUE}>None</SelectItem>
                      <SelectItem value="0">Out (0 lb)</SelectItem>
                      {LB_OPTIONS.map(lb => (
                        <SelectItem key={lb} value={String(lb)}>
                          {formatLbs(lb)} lb
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label className="flex items-center gap-1.5">
                    <Stethoscope className="h-3.5 w-3.5 text-green-600" />
                    Clinic Bulk qty (lbs)
                    {selectedHerbExistingClinicBulk && (
                      <span className="text-xs text-muted-foreground font-normal ml-1">
                        (currently {formatLbs(selectedHerbExistingClinicBulk.quantity ?? 0)} lb)
                      </span>
                    )}
                  </Label>
                  <Select
                    value={selectedClinicBulkQty !== null ? String(selectedClinicBulkQty) : NONE_VALUE}
                    onValueChange={(v) => setSelectedClinicBulkQty(v === NONE_VALUE ? null : Number(v))}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE_VALUE}>None</SelectItem>
                      <SelectItem value="0">Out (0 lb)</SelectItem>
                      {LB_OPTIONS.map(lb => (
                        <SelectItem key={lb} value={String(lb)}>
                          {formatLbs(lb)} lb
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label>Notes (optional)</Label>
                  <Textarea
                    placeholder="Add any notes about this herb..."
                    value={selectedNotes}
                    onChange={(e) => setSelectedNotes(e.target.value)}
                    rows={2}
                  />
                </div>

                {selectedHerbExistingBulk && (
                  <p className="text-xs text-amber-600 dark:text-amber-400">
                    This herb already has {formatLbs(selectedHerbExistingBulk.quantity ?? 0)} lb in bulk — saving will update it.
                  </p>
                )}

                <Button
                  className="w-full"
                  onClick={handleAdd}
                  disabled={(!selectedHerbId && !herbPickerSearch.trim()) || addInventory.isPending || updateInventory.isPending || addHerb.isPending}
                >
                  {(addInventory.isPending || updateInventory.isPending || addHerb.isPending)
                    ? 'Saving...'
                    : selectedHerbExistingBulk
                    ? 'Update Bulk Inventory'
                    : !selectedHerbId && herbPickerSearch.trim()
                    ? `Add "${herbPickerSearch.trim()}" to Bulk`
                    : 'Add to Bulk Inventory'}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {/* Transfer to Clinic Bulk dialog */}
      <Dialog open={!!transferItem} onOpenChange={(open) => { if (!open) { setTransferItem(null); setTransferQty(1); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Stethoscope className="h-4 w-4 text-green-600" />
              Move to Clinic Bulk
            </DialogTitle>
          </DialogHeader>
          {transferItem && (
            <div className="space-y-4 pt-2">
              <p className="text-sm text-muted-foreground">
                {transferItem.herbs ? getDisplayName(transferItem.herbs) : ''} — {formatLbs(Number(transferItem.quantity ?? 0))} lb available in Bulk
              </p>
              <div className="space-y-2">
                <Label>Amount to move (lbs)</Label>
                <Select
                  value={String(transferQty)}
                  onValueChange={(v) => setTransferQty(Number(v))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LB_OPTIONS.filter(lb => lb <= Number(transferItem.quantity ?? 0)).map(lb => (
                      <SelectItem key={lb} value={String(lb)}>
                        {formatLbs(lb)} lb
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex gap-2 justify-end">
                <Button variant="outline" onClick={() => { setTransferItem(null); setTransferQty(1); }}>Cancel</Button>
                <Button onClick={handleTransferToClinic} disabled={updateInventory.isPending || addInventory.isPending}>
                  Move to Clinic Bulk
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Search and filter bar */}
      <div className="flex items-center gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search bulk herbs..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9"
          />
        </div>
        <Toggle
          pressed={showLowOnly}
          onPressedChange={setShowLowOnly}
          variant="outline"
          className="gap-1 data-[state=on]:bg-yellow-500/20 data-[state=on]:text-yellow-700 dark:data-[state=on]:text-yellow-400"
        >
          <Filter className="h-4 w-4" />
          Low Stock{lowCount > 0 && ` (${lowCount})`}
        </Toggle>
      </div>

      {/* Inventory grid */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {isLoading ? (
          <p className="text-sm text-muted-foreground col-span-full">Loading...</p>
        ) : filteredInventory.length === 0 ? (
          <p className="text-sm text-muted-foreground italic col-span-full">
            {searchQuery ? 'No matching herbs' : 'No bulk herbs yet. Add some to get started!'}
          </p>
        ) : (
          filteredInventory.map((item) => {
            const backstock = backstockByHerbId.get(item.herb_id);
            const clinicBulk = clinicBulkByHerbId.get(item.herb_id);
            return (
              <BulkItemCard
                key={item.id}
                item={item}
                backstockQty={backstock?.quantity != null ? Number(backstock.quantity) : null}
                clinicBulkQty={clinicBulk?.quantity != null ? Number(clinicBulk.quantity) : null}
                lot={showBatchInfo ? currentLotByHerbId.get(item.herb_id) ?? null : null}
                isEditing={editingId === item.id}
                editQuantity={editQuantity}
                editBackstockQty={editBackstockQty}
                editClinicBulkQty={editClinicBulkQty}
                editHerbName={editHerbName}
                editNotes={editNotes}
                onStartEdit={() => {
                  setEditingId(item.id);
                  setEditQuantity(Number(item.quantity ?? 1));
                  setEditBackstockQty(backstock?.quantity != null ? Number(backstock.quantity) : null);
                  setEditClinicBulkQty(clinicBulk?.quantity != null ? Number(clinicBulk.quantity) : null);
                  setEditHerbName(item.herbs?.name || '');
                  setEditCommonName(item.herbs?.common_name || '');
                  setEditLatinName(item.herbs?.latin_name || '');
                  setEditPinyinName(item.herbs?.pinyin_name || '');
                  setEditPreferredName(item.herbs?.preferred_name ?? null);
                  setEditLowThreshold(item.herbs?.low_threshold_lb ?? DEFAULT_LOW_THRESHOLD);
                  setEditNotes(item.notes || '');
                }}
                onCancelEdit={() => setEditingId(null)}
                onSaveEdit={() => handleUpdateItem(item.id, item.herb_id, editHerbName)}
                onQuantityChange={setEditQuantity}
                onBackstockQtyChange={setEditBackstockQty}
                onClinicBulkQtyChange={setEditClinicBulkQty}
                onHerbNameChange={setEditHerbName}
                onCommonNameChange={setEditCommonName}
                onLatinNameChange={setEditLatinName}
                onPinyinNameChange={setEditPinyinName}
                onPreferredNameChange={setEditPreferredName}
                onLowThresholdChange={setEditLowThreshold}
                onNotesChange={setEditNotes}
                editCommonName={editCommonName}
                editLatinName={editLatinName}
                editPinyinName={editPinyinName}
                editPreferredName={editPreferredName}
                editLowThreshold={editLowThreshold}
                onDelete={() => handleDelete(item.id)}
                onTransferToClinic={() => handleOpenTransfer(item)}
              />
            );
          })
        )}
      </div>
    </div>
  );
}

interface BulkItemCardProps {
  item: InventoryItem;
  backstockQty: number | null;
  clinicBulkQty: number | null;
  lot?: BulkBatch | null;
  isEditing: boolean;
  editQuantity: number;
  editBackstockQty: number | null;
  editClinicBulkQty: number | null;
  editHerbName: string;
  editCommonName: string;
  editLatinName: string;
  editPinyinName: string;
  editPreferredName: 'common' | 'latin' | 'pinyin' | null;
  editLowThreshold: number;
  editNotes: string;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onSaveEdit: () => void;
  onQuantityChange: (qty: number) => void;
  onBackstockQtyChange: (qty: number | null) => void;
  onClinicBulkQtyChange: (qty: number | null) => void;
  onHerbNameChange: (name: string) => void;
  onCommonNameChange: (name: string) => void;
  onLatinNameChange: (name: string) => void;
  onPinyinNameChange: (name: string) => void;
  onPreferredNameChange: (val: 'common' | 'latin' | 'pinyin' | null) => void;
  onLowThresholdChange: (val: number) => void;
  onNotesChange: (notes: string) => void;
  onDelete: () => void;
  onTransferToClinic: () => void;
}

function BulkItemCard({
  item,
  backstockQty,
  clinicBulkQty,
  lot,
  isEditing,
  editQuantity,
  editBackstockQty,
  editClinicBulkQty,
  editHerbName,
  editCommonName,
  editLatinName,
  editPinyinName,
  editPreferredName,
  editLowThreshold,
  editNotes,
  onStartEdit,
  onCancelEdit,
  onSaveEdit,
  onQuantityChange,
  onBackstockQtyChange,
  onClinicBulkQtyChange,
  onHerbNameChange,
  onCommonNameChange,
  onLatinNameChange,
  onPinyinNameChange,
  onPreferredNameChange,
  onLowThresholdChange,
  onNotesChange,
  onDelete,
  onTransferToClinic,
}: BulkItemCardProps) {
  const qty = Number(item.quantity ?? 1);
  const herbThreshold = Number(item.herbs?.low_threshold_lb ?? DEFAULT_LOW_THRESHOLD);
  const isOrdered = item.status === 'ordered';
  const isLow = !isOrdered && qty > 0 && qty <= herbThreshold;
  const isOut = !isOrdered && qty <= 0;

  return (
    <>
      {/* Edit dialog */}
      <Dialog open={isEditing} onOpenChange={(open) => { if (!open) onCancelEdit(); }}>
        <DialogContent className="flex flex-col max-h-[90vh]">
          <DialogHeader className="shrink-0">
            <DialogTitle>Edit Bulk Herb</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-2 overflow-y-auto pr-1">
            <div className="space-y-2">
              <Label>Primary name</Label>
              <Input
                value={editHerbName}
                onChange={(e) => onHerbNameChange(e.target.value)}
                placeholder="e.g. Althea"
              />
            </div>
            <div className="space-y-2">
              <Label>Common name (optional)</Label>
              <Input
                value={editCommonName}
                onChange={(e) => onCommonNameChange(e.target.value)}
                placeholder="e.g. Marshmallow"
              />
            </div>
            <div className="space-y-2">
              <Label>Latin / botanical name (optional)</Label>
              <Input
                value={editLatinName}
                onChange={(e) => onLatinNameChange(e.target.value)}
                placeholder="e.g. Althaea officinalis"
              />
            </div>
            <div className="space-y-2">
              <Label>Pinyin name (optional)</Label>
              <Input
                value={editPinyinName}
                onChange={(e) => onPinyinNameChange(e.target.value)}
                placeholder="e.g. Huang Qi"
              />
            </div>
            <div className="space-y-2">
              <Label>Display name</Label>
              <Select
                value={editPreferredName ?? '__default__'}
                onValueChange={(v) => onPreferredNameChange(v === '__default__' ? null : v as 'common' | 'latin' | 'pinyin')}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__default__">Primary ({editHerbName || 'name'})</SelectItem>
                  {editCommonName && <SelectItem value="common">Common ({editCommonName})</SelectItem>}
                  {editLatinName && <SelectItem value="latin">Latin ({editLatinName})</SelectItem>}
                  {editPinyinName && <SelectItem value="pinyin">Pinyin ({editPinyinName})</SelectItem>}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Bulk qty (lbs)</Label>
              <Select
                value={String(editQuantity)}
                onValueChange={(v) => onQuantityChange(Number(v))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="0">Out (0 lb)</SelectItem>
                  {LB_OPTIONS.map(lb => (
                    <SelectItem key={lb} value={String(lb)}>
                      {formatLbs(lb)} lb
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label className="flex items-center gap-1.5">
                <Archive className="h-3.5 w-3.5 text-blue-500" />
                Backstock qty (lbs)
              </Label>
              <Select
                value={editBackstockQty !== null ? String(editBackstockQty) : NONE_VALUE}
                onValueChange={(v) => onBackstockQtyChange(v === NONE_VALUE ? null : Number(v))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE_VALUE}>None</SelectItem>
                  <SelectItem value="0">Out (0 lb)</SelectItem>
                  {LB_OPTIONS.map(lb => (
                    <SelectItem key={lb} value={String(lb)}>
                      {formatLbs(lb)} lb
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label className="flex items-center gap-1.5">
                <Stethoscope className="h-3.5 w-3.5 text-green-600" />
                Clinic Bulk qty (lbs)
              </Label>
              <Select
                value={editClinicBulkQty !== null ? String(editClinicBulkQty) : NONE_VALUE}
                onValueChange={(v) => onClinicBulkQtyChange(v === NONE_VALUE ? null : Number(v))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE_VALUE}>None</SelectItem>
                  <SelectItem value="0">Out (0 lb)</SelectItem>
                  {LB_OPTIONS.map(lb => (
                    <SelectItem key={lb} value={String(lb)}>
                      {formatLbs(lb)} lb
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Low stock alert at</Label>
              <Select
                value={String(editLowThreshold)}
                onValueChange={(v) => onLowThresholdChange(Number(v))}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {THRESHOLD_OPTIONS.map(t => (
                    <SelectItem key={t} value={String(t)}>{t === 0 ? '0 lb (only when out)' : `${formatLbs(t)} lb`}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Notes (optional)</Label>
              <Textarea
                placeholder="Notes..."
                value={editNotes}
                onChange={(e) => onNotesChange(e.target.value)}
                rows={2}
              />
            </div>

            <div className="flex gap-2 justify-end">
              <Button variant="outline" onClick={onCancelEdit}>Cancel</Button>
              <Button onClick={onSaveEdit}>Save</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Card (always visible) */}
      <Card
        className={cn(
          "transition-colors",
          isOrdered ? "border-blue-500/30 bg-blue-500/5"
          : isOut ? "border-red-500/30 bg-red-500/5"
          : isLow ? "border-yellow-500/30 bg-yellow-500/5"
          : "border-green-500/30 bg-green-500/5"
        )}
      >
        <CardContent className="px-3 py-2">
          <div className="flex items-center gap-2 min-w-0">
            {/* Name */}
            <div className="flex-1 min-w-0">
              {item.herbs ? (() => {
                const display = getDisplayName(item.herbs);
                const alts = [item.herbs.name, item.herbs.common_name, item.herbs.latin_name, item.herbs.pinyin_name]
                  .filter((n): n is string => !!n && n !== display);
                return (
                  <>
                    <p className="text-sm font-medium truncate leading-tight">
                      <HerbNameButton herb={item.herbs}>{display}</HerbNameButton>
                      {item.herbs.harvest && (
                        <span className="ml-1.5 rounded bg-emerald-100 px-1.5 py-0.5 align-middle text-[10px] font-semibold uppercase text-emerald-800">Harvest</span>
                      )}
                    </p>
                    {alts.length > 0 && (
                      <p className="text-xs text-muted-foreground truncate leading-tight">{alts.join(' · ')}</p>
                    )}
                    {lot && (
                      <p className="text-xs font-mono text-muted-foreground/80 truncate leading-tight">
                        Lot {lot.batch_number}
                      </p>
                    )}
                  </>
                );
              })() : null}
            </div>
            {/* Backstock badge */}
            {backstockQty !== null && (
              <span className="flex items-center gap-0.5 text-xs font-medium text-blue-600 dark:text-blue-400 whitespace-nowrap">
                <Archive className="h-3 w-3" />
                {formatLbs(backstockQty)}
              </span>
            )}
            {/* Clinic Bulk badge */}
            {clinicBulkQty !== null && (
              <span className="flex items-center gap-0.5 text-xs font-medium text-green-600 dark:text-green-400 whitespace-nowrap">
                <Stethoscope className="h-3 w-3" />
                {formatLbs(clinicBulkQty)}
              </span>
            )}
            {/* Quantity badge */}
            <LbsBadge qty={qty} lowThreshold={herbThreshold} isOrdered={isOrdered} />
            {/* Actions */}
            <Button
              size="icon"
              variant="ghost"
              className="h-7 w-7 shrink-0"
              onClick={onTransferToClinic}
              disabled={qty <= 0}
              title="Move to Clinic Bulk"
            >
              <Stethoscope className="h-3.5 w-3.5 text-muted-foreground" />
            </Button>
            <Button size="icon" variant="ghost" className="h-7 w-7 shrink-0" onClick={onStartEdit}>
              <Edit2 className="h-3.5 w-3.5 text-muted-foreground" />
            </Button>
            <Button size="icon" variant="ghost" className="h-7 w-7 shrink-0" onClick={onDelete}>
              <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
            </Button>
          </div>
          {item.notes && (
            <p className="text-xs text-muted-foreground mt-1 line-clamp-1 pl-0">{item.notes}</p>
          )}
        </CardContent>
      </Card>
    </>
  );
}

function LbsBadge({ qty, lowThreshold, isOrdered }: { qty: number; lowThreshold: number; isOrdered?: boolean }) {
  const isOut = qty <= 0;
  const isLow = !isOut && qty <= lowThreshold;
  return (
    <span
      className={cn(
        "rounded-full px-2 py-1 text-xs font-medium whitespace-nowrap",
        isOrdered
          ? "bg-blue-500/20 text-blue-700 dark:text-blue-400"
          : isOut
          ? "bg-red-500/20 text-red-700 dark:text-red-400"
          : isLow
          ? "bg-yellow-500/20 text-yellow-700 dark:text-yellow-400"
          : "bg-green-500/20 text-green-700 dark:text-green-400"
      )}
    >
      {isOrdered ? 'ORDERED' : isOut ? 'OUT' : `${formatLbs(qty)} lb`}
    </span>
  );
}

// ─── Stock Count View ────────────────────────────────────────────────────────

// ─── Stock count draft persistence ───────────────────────────────────────────
const STOCK_COUNT_DRAFT_KEY = 'herbInventory.stockCountDraft.v1';
type DraftEntries = Array<[string, number | 'out' | null]>;

function loadStockCountDraft(): { bulk: DraftEntries; bs: DraftEntries; cb: DraftEntries } {
  try {
    const raw = sessionStorage.getItem(STOCK_COUNT_DRAFT_KEY);
    if (raw) {
      const d = JSON.parse(raw);
      return { bulk: d.bulk ?? [], bs: d.bs ?? [], cb: d.cb ?? [] };
    }
  } catch { /* ignore corrupt or unavailable storage */ }
  return { bulk: [], bs: [], cb: [] };
}

function saveStockCountDraft(bulk: DraftEntries, bs: DraftEntries, cb: DraftEntries) {
  try {
    if (bulk.length + bs.length + cb.length === 0) sessionStorage.removeItem(STOCK_COUNT_DRAFT_KEY);
    else sessionStorage.setItem(STOCK_COUNT_DRAFT_KEY, JSON.stringify({ bulk, bs, cb }));
  } catch { /* storage unavailable: skip */ }
}

function clearStockCountDraft() {
  try { sessionStorage.removeItem(STOCK_COUNT_DRAFT_KEY); } catch { /* ignore */ }
}

function BulkStockCountView({
  inventory,
  backstockInventory,
  clinicBulkInventory,
  herbs,
  onExit,
}: {
  inventory: InventoryItem[];
  backstockInventory: InventoryItem[];
  clinicBulkInventory: InventoryItem[];
  herbs: Herb[];
  onExit: () => void;
}) {
  const bulkUpsert = useBulkUpsert();
  const addInventory = useAddInventory();
  const updateInventory = useUpdateInventory();
  const addHerb = useAddHerb();
  const [search, setSearch] = useState('');
  const [newHerbName, setNewHerbName] = useState('');
  const [isAddingHerb, setIsAddingHerb] = useState(false);

  // herb_id → existing bulk inventory item
  const existingById = useMemo(() => {
    const map = new Map<string, InventoryItem>();
    for (const item of inventory) map.set(item.herb_id, item);
    return map;
  }, [inventory]);

  // herb_id → existing bulk_backstock inventory item
  const backstockById = useMemo(() => {
    const map = new Map<string, InventoryItem>();
    for (const item of backstockInventory) map.set(item.herb_id, item);
    return map;
  }, [backstockInventory]);

  // herb_id → existing bulk_clinic inventory item
  const clinicBulkById = useMemo(() => {
    const map = new Map<string, InventoryItem>();
    for (const item of clinicBulkInventory) map.set(item.herb_id, item);
    return map;
  }, [clinicBulkInventory]);

  // herbName (lowercase) → herb record — case-insensitive so HERB_LIST names match DB names
  // e.g. HERB_LIST "Black Cohosh" matches DB "Black cohosh"
  const herbByName = useMemo(() => {
    const map = new Map<string, Herb>();
    for (const h of herbs) map.set(h.name.toLowerCase(), h);
    return map;
  }, [herbs]);

  // Extra herb names added during this stock count session (not yet in HERB_LIST or DB inventory)
  const [sessionHerbNames, setSessionHerbNames] = useState<string[]>([]);

  // Full list of herb names for display: HERB_LIST + any bulk inventory herbs not in it
  // Uses herbs.name as the canonical key throughout
  const allHerbNames = useMemo(() => {
    // Collect herb_ids already covered by HERB_LIST entries (case-insensitive name match).
    // This prevents a misspelled DB name (e.g. "dandleion root") from appearing as an
    // extra row when the correct herb record is already matched by a HERB_LIST entry.
    const coveredHerbIds = new Set<string>();
    for (const listName of HERB_LIST) {
      const herb = herbByName.get(listName.toLowerCase());
      if (herb) coveredHerbIds.add(herb.id);
    }
    const extra: string[] = [];
    const seenExtraHerbIds = new Set<string>();
    for (const item of inventory) {
      const name = item.herbs?.name;
      if (name && !coveredHerbIds.has(item.herb_id) && !seenExtraHerbIds.has(item.herb_id)) {
        seenExtraHerbIds.add(item.herb_id);
        extra.push(name);
      }
    }
    // Merge, dedupe case-insensitively (duplicate rows must never render twice), sort by display name
    const merged = [...HERB_LIST, ...extra, ...sessionHerbNames];
    // Also collapse names that resolve to the same herb record (e.g. duplicate herbs rows
    // or alias names), keyed by herb id when matched, otherwise by lowercase name.
    const seenKeys = new Set<string>();
    const unique = merged.filter(n => {
      const nameKey = n.trim().toLowerCase();
      const herb = herbByName.get(n.toLowerCase());
      const key = herb ? `id:${herb.id}` : `name:${nameKey}`;
      if (seenKeys.has(key)) return false;
      seenKeys.add(key);
      return true;
    });
    return unique.sort((a, b) => {
      const dispA = herbByName.get(a.toLowerCase()) ? getDisplayName(herbByName.get(a.toLowerCase())!) : a;
      const dispB = herbByName.get(b.toLowerCase()) ? getDisplayName(herbByName.get(b.toLowerCase())!) : b;
      return dispA.localeCompare(dispB, undefined, { sensitivity: 'base' });
    });
  }, [inventory, herbByName, sessionHerbNames]);

  // herbName → selected bulk qty (keyed by herbs.name, looked up via herbByName → herb_id → existingById)
  // Unsaved edits survive an accidental reload / remount via sessionStorage.
  const initialDraft = useMemo(() => loadStockCountDraft(), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [selections, setSelections] = useState<Map<string, number | 'out' | null>>(
    () => new Map(initialDraft.bulk as [string, number | 'out' | null][]));
  // herbName → selected backstock qty
  const [backstockSelections, setBackstockSelections] = useState<Map<string, number | null>>(
    () => new Map(initialDraft.bs as [string, number | null][]));
  // herbName → selected clinic bulk qty
  const [clinicBulkSelections, setClinicBulkSelections] = useState<Map<string, number | null>>(
    () => new Map(initialDraft.cb as [string, number | null][]));
  // Track which herbs the user has manually tapped so DB sync doesn't overwrite them
  const [userTouched, setUserTouched] = useState<Set<string>>(() => new Set(initialDraft.bulk.map(([n]) => n)));
  const [userTouchedBs, setUserTouchedBs] = useState<Set<string>>(() => new Set(initialDraft.bs.map(([n]) => n)));
  const [userTouchedCb, setUserTouchedCb] = useState<Set<string>>(() => new Set(initialDraft.cb.map(([n]) => n)));

  // Sync bulk selections from DB. Looks up by herb_id to avoid name-mismatch bugs.
  useEffect(() => {
    setSelections(prev => {
      const next = new Map(prev);
      for (const name of allHerbNames) {
        if (userTouched.has(name)) continue;
        const herb = herbByName.get(name.toLowerCase());
        const existing = herb ? existingById.get(herb.id) : undefined;
        if (existing) {
          const qty = Number(existing.quantity ?? 0);
          next.set(name, qty === 0 ? 'out' : qty);
        } else if (!next.has(name)) {
          next.set(name, null);
        }
      }
      return next;
    });
  }, [existingById, allHerbNames, herbByName]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sync backstock selections from DB, also by herb_id.
  useEffect(() => {
    setBackstockSelections(prev => {
      const next = new Map(prev);
      for (const name of allHerbNames) {
        if (userTouchedBs.has(name)) continue;
        const herb = herbByName.get(name.toLowerCase());
        const existing = herb ? backstockById.get(herb.id) : undefined;
        if (existing) {
          next.set(name, Number(existing.quantity ?? 0));
        } else if (!next.has(name)) {
          next.set(name, null);
        }
      }
      return next;
    });
  }, [backstockById, allHerbNames, herbByName]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sync clinic bulk selections from DB, also by herb_id.
  useEffect(() => {
    setClinicBulkSelections(prev => {
      const next = new Map(prev);
      for (const name of allHerbNames) {
        if (userTouchedCb.has(name)) continue;
        const herb = herbByName.get(name.toLowerCase());
        const existing = herb ? clinicBulkById.get(herb.id) : undefined;
        if (existing) {
          next.set(name, Number(existing.quantity ?? 0));
        } else if (!next.has(name)) {
          next.set(name, null);
        }
      }
      return next;
    });
  }, [clinicBulkById, allHerbNames, herbByName]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleAddNewHerb = async () => {
    const name = newHerbName.trim();
    if (!name) return;
    setIsAddingHerb(true);
    try {
      await addHerb.mutateAsync({ name });
      setSessionHerbNames(prev => prev.includes(name) ? prev : [...prev, name]);
      setSelections(prev => { const next = new Map(prev); next.set(name, null); return next; });
      setNewHerbName('');
      toast.success(`"${name}" added`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to add herb');
    } finally {
      setIsAddingHerb(false);
    }
  };

  const toggle = (herbName: string, value: number | 'out') => {
    setUserTouched(prev => new Set(prev).add(herbName));
    setSelections(prev => {
      const next = new Map(prev);
      next.set(herbName, prev.get(herbName) === value ? null : value);
      return next;
    });
  };

  const toggleBackstock = (herbName: string, value: number) => {
    setUserTouchedBs(prev => new Set(prev).add(herbName));
    setBackstockSelections(prev => {
      const next = new Map(prev);
      next.set(herbName, prev.get(herbName) === value ? null : value);
      return next;
    });
  };

  const toggleClinicBulk = (herbName: string, value: number) => {
    setUserTouchedCb(prev => new Set(prev).add(herbName));
    setClinicBulkSelections(prev => {
      const next = new Map(prev);
      next.set(herbName, prev.get(herbName) === value ? null : value);
      return next;
    });
  };

  // Count changed bulk selections (compare against DB via herb_id)
  const changedCount = Array.from(selections.entries()).filter(([name, sel]) => {
    if (sel === null) return false;
    const herb = herbByName.get(name.toLowerCase());
    const existing = herb ? existingById.get(herb.id) : undefined;
    const dbQty = existing != null ? Number(existing.quantity ?? 0) : null;
    const dbVal: number | 'out' | null = dbQty === null ? null : dbQty === 0 ? 'out' : dbQty;
    return sel !== dbVal;
  }).length
    + Array.from(backstockSelections.entries()).filter(([name, qty]) => {
      if (qty === null) return false;
      const herb = herbByName.get(name.toLowerCase());
      const existing = herb ? backstockById.get(herb.id) : undefined;
      return qty !== (existing?.quantity != null ? Number(existing.quantity) : null);
    }).length
    + Array.from(clinicBulkSelections.entries()).filter(([name, qty]) => {
      if (qty === null) return false;
      const herb = herbByName.get(name.toLowerCase());
      const existing = herb ? clinicBulkById.get(herb.id) : undefined;
      return qty !== (existing?.quantity != null ? Number(existing.quantity) : null);
    }).length;

  // ── Unsaved-edit protection ───────────────────────────────────────────────
  const hasUnsaved = changedCount > 0;

  // Persist touched selections so a reload or remount can restore them.
  useEffect(() => {
    saveStockCountDraft(
      Array.from(selections.entries()).filter(([n, v]) => userTouched.has(n) && v !== null),
      Array.from(backstockSelections.entries()).filter(([n, v]) => userTouchedBs.has(n) && v !== null),
      Array.from(clinicBulkSelections.entries()).filter(([n, v]) => userTouchedCb.has(n) && v !== null),
    );
  }, [selections, backstockSelections, clinicBulkSelections, userTouched, userTouchedBs, userTouchedCb]);

  // Browser tab close / refresh warning.
  useEffect(() => {
    if (!hasUnsaved) return;
    const handler = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [hasUnsaved]);

  // Phone back swipe / browser back button: keep the user here and ask first.
  useEffect(() => {
    if (!hasUnsaved) return;
    window.history.pushState({ stockCountGuard: true }, '');
    const onPop = () => {
      if (window.confirm('You have unsaved stock count edits. Leave without saving?')) {
        clearStockCountDraft();
        onExit();
      } else {
        window.history.pushState({ stockCountGuard: true }, '');
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [hasUnsaved]); // eslint-disable-line react-hooks/exhaustive-deps

  // Back arrow / Done button: confirm before discarding edits.
  const requestExit = () => {
    if (hasUnsaved && !window.confirm('You have unsaved stock count edits. Leave without saving?')) return;
    clearStockCountDraft();
    onExit();
  };

  const filteredHerbs = useMemo(() => {
    if (!search.trim()) return allHerbNames;
    const q = search.toLowerCase();
    return allHerbNames.filter(h => {
      if (h.toLowerCase().includes(q)) return true;
      const dbHerb = herbByName.get(h.toLowerCase());
      if (!dbHerb) return false;
      return !!(
        dbHerb.common_name?.toLowerCase().includes(q) ||
        dbHerb.latin_name?.toLowerCase().includes(q) ||
        dbHerb.pinyin_name?.toLowerCase().includes(q) ||
        getDisplayName(dbHerb).toLowerCase().includes(q)
      );
    });
  }, [search, herbByName, allHerbNames]);

  const handleSave = async () => {
    const entries: Parameters<typeof bulkUpsert.mutateAsync>[0] = [];
    for (const [herbName, sel] of selections.entries()) {
      if (sel === null) continue;
      const herb = herbByName.get(herbName.toLowerCase());
      const existing = herb ? existingById.get(herb.id) : undefined;
      const dbQty = existing != null ? Number(existing.quantity ?? 0) : null;
      const dbVal: number | 'out' | null = dbQty === null ? null : dbQty === 0 ? 'out' : dbQty;
      if (sel === dbVal) continue;
      const quantity = sel === 'out' ? 0 : sel;
      const herbThreshold = Number(herb?.low_threshold_lb ?? DEFAULT_LOW_THRESHOLD);
      const status = calcBulkStatus(quantity, herbThreshold);
      entries.push({ herbName, quantity, status, herbId: herb?.id });
    }

    const bsEntriesToSave: Array<{ herbName: string; bsQty: number }> = [];
    for (const [herbName, bsQty] of backstockSelections.entries()) {
      if (bsQty === null) continue;
      const herb = herbByName.get(herbName.toLowerCase());
      const existing = herb ? backstockById.get(herb.id) : undefined;
      const dbBsVal = existing?.quantity != null ? Number(existing.quantity) : null;
      if (bsQty === dbBsVal) continue;
      bsEntriesToSave.push({ herbName, bsQty });
    }

    const cbEntriesToSave: Array<{ herbName: string; cbQty: number }> = [];
    for (const [herbName, cbQty] of clinicBulkSelections.entries()) {
      if (cbQty === null) continue;
      const herb = herbByName.get(herbName.toLowerCase());
      const existing = herb ? clinicBulkById.get(herb.id) : undefined;
      const dbCbVal = existing?.quantity != null ? Number(existing.quantity) : null;
      if (cbQty === dbCbVal) continue;
      cbEntriesToSave.push({ herbName, cbQty });
    }

    if (entries.length === 0 && bsEntriesToSave.length === 0 && cbEntriesToSave.length === 0) {
      toast.info('No changes to save.');
      return;
    }

    let bulkSaveError: unknown = null;
    try {
      await bulkUpsert.mutateAsync(entries);
    } catch (e) {
      bulkSaveError = e;
    }

    if (bulkSaveError !== null) {
      const err = bulkSaveError as { message?: string };
      console.error('Stock count bulk save error:', bulkSaveError);
      toast.error(err?.message ?? 'Save failed');
      return;
    }

    let backstockErrors = 0;
    for (const { herbName, bsQty } of bsEntriesToSave) {
      const herb = herbByName.get(herbName.toLowerCase());
      const existingBackstock = herb ? backstockById.get(herb.id) : undefined;
      const bsStatus = calcBulkStatus(bsQty, DEFAULT_LOW_THRESHOLD);
      try {
        if (existingBackstock) {
          await updateInventory.mutateAsync({ id: existingBackstock.id, quantity: bsQty, status: bsStatus });
        } else if (herb) {
          await addInventory.mutateAsync({ herb_id: herb.id, location: 'bulk_backstock', quantity: bsQty, status: bsStatus });
        }
      } catch {
        backstockErrors++;
      }
    }

    let clinicBulkErrors = 0;
    for (const { herbName, cbQty } of cbEntriesToSave) {
      const herb = herbByName.get(herbName.toLowerCase());
      const existingClinicBulk = herb ? clinicBulkById.get(herb.id) : undefined;
      const herbThreshold = Number(herb?.low_threshold_lb ?? DEFAULT_LOW_THRESHOLD);
      const cbStatus = calcBulkStatus(cbQty, herbThreshold);
      try {
        if (existingClinicBulk) {
          await updateInventory.mutateAsync({ id: existingClinicBulk.id, quantity: cbQty, status: cbStatus });
        } else if (herb) {
          await addInventory.mutateAsync({ herb_id: herb.id, location: 'bulk_clinic', quantity: cbQty, status: cbStatus });
        }
      } catch {
        clinicBulkErrors++;
      }
    }

    const skipped = backstockErrors + clinicBulkErrors;
    const totalSaved = entries.length + bsEntriesToSave.length + cbEntriesToSave.length - skipped;
    clearStockCountDraft();
    toast.success(`Saved ${totalSaved} change${totalSaved !== 1 ? 's' : ''}${skipped > 0 ? ` (${skipped} skipped)` : ''}`, { duration: 2000 });
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={requestExit}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div>
          <h2 className="text-xl font-bold">Stock Count</h2>
          <p className="text-sm text-muted-foreground">Current quantities shown selected. Tap to change, then save.</p>
        </div>
      </div>

      {/* Search */}
      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input placeholder="Search herbs..." value={search} onChange={e => setSearch(e.target.value)} className="pl-9" />
      </div>

      {/* Column headers */}
      <div className="flex items-center gap-2 px-3 py-1 text-xs font-semibold text-muted-foreground">
        <span className="w-36 flex-shrink-0">Herb</span>
        <span className="flex-1">Bulk (lbs)</span>
        <span className="flex-1 flex items-center gap-1">
          <Archive className="h-3 w-3 text-blue-500" />
          Backstock (lbs)
        </span>
        <span className="flex-1 flex items-center gap-1">
          <Stethoscope className="h-3 w-3 text-green-600" />
          Clinic Bulk (lbs)
        </span>
      </div>

      {/* Herb list */}
      <div className="divide-y rounded-lg border bg-background">
        {filteredHerbs.map(herbName => {
          const sel = selections.get(herbName);
          const bsSel = backstockSelections.get(herbName);
          const cbSel = clinicBulkSelections.get(herbName);
          return (
            <div key={herbName} className="flex items-start gap-2 px-3 py-2">
              <span className="w-36 flex-shrink-0 text-sm font-medium pt-1">
                {herbByName.get(herbName.toLowerCase()) ? getDisplayName(herbByName.get(herbName.toLowerCase())!) : herbName}
              </span>
              {/* Bulk qty buttons */}
              <div className="flex flex-wrap gap-1 flex-1">
                {STOCK_COUNT_OPTIONS.map(opt => (
                  <button
                    key={opt}
                    onClick={() => toggle(herbName, opt)}
                    className={cn(
                      'rounded px-2 py-1 text-xs font-medium border transition-colors',
                      sel === opt
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-background text-foreground border-border hover:bg-muted'
                    )}
                  >
                    {opt}
                  </button>
                ))}
                <button
                  onClick={() => toggle(herbName, 'out')}
                  className={cn(
                    'rounded px-2 py-1 text-xs font-medium border transition-colors',
                    sel === 'out'
                      ? 'bg-destructive text-destructive-foreground border-destructive'
                      : 'bg-background text-foreground border-border hover:bg-muted'
                  )}
                >
                  OUT
                </button>
                {sel !== null && (
                  <button
                    onClick={() => toggle(herbName, sel as number | 'out')}
                    className="rounded px-2 py-1 text-xs font-medium border border-border bg-background text-muted-foreground hover:bg-muted"
                    title="Clear"
                  >
                    ✕
                  </button>
                )}
              </div>
              {/* Backstock qty buttons */}
              <div className="flex flex-wrap gap-1 flex-1">
                {STOCK_COUNT_OPTIONS.map(opt => (
                  <button
                    key={opt}
                    onClick={() => toggleBackstock(herbName, opt)}
                    className={cn(
                      'rounded px-2 py-1 text-xs font-medium border transition-colors',
                      bsSel === opt
                        ? 'bg-blue-500 text-white border-blue-500'
                        : 'bg-background text-foreground border-border hover:bg-muted'
                    )}
                  >
                    {opt}
                  </button>
                ))}
                <button
                  onClick={() => toggleBackstock(herbName, 0)}
                  className={cn(
                    'rounded px-2 py-1 text-xs font-medium border transition-colors',
                    bsSel === 0
                      ? 'bg-destructive text-destructive-foreground border-destructive'
                      : 'bg-background text-foreground border-border hover:bg-muted'
                  )}
                >
                  OUT
                </button>
                {bsSel !== null && (
                  <button
                    onClick={() => toggleBackstock(herbName, bsSel as number)}
                    className="rounded px-2 py-1 text-xs font-medium border border-border bg-background text-muted-foreground hover:bg-muted"
                    title="Clear backstock"
                  >
                    ✕
                  </button>
                )}
              </div>
              {/* Clinic Bulk qty buttons */}
              <div className="flex flex-wrap gap-1 flex-1">
                {STOCK_COUNT_OPTIONS.map(opt => (
                  <button
                    key={opt}
                    onClick={() => toggleClinicBulk(herbName, opt)}
                    className={cn(
                      'rounded px-2 py-1 text-xs font-medium border transition-colors',
                      cbSel === opt
                        ? 'bg-green-600 text-white border-green-600'
                        : 'bg-background text-foreground border-border hover:bg-muted'
                    )}
                  >
                    {opt}
                  </button>
                ))}
                <button
                  onClick={() => toggleClinicBulk(herbName, 0)}
                  className={cn(
                    'rounded px-2 py-1 text-xs font-medium border transition-colors',
                    cbSel === 0
                      ? 'bg-destructive text-destructive-foreground border-destructive'
                      : 'bg-background text-foreground border-border hover:bg-muted'
                  )}
                >
                  OUT
                </button>
                {cbSel !== null && (
                  <button
                    onClick={() => toggleClinicBulk(herbName, cbSel as number)}
                    className="rounded px-2 py-1 text-xs font-medium border border-border bg-background text-muted-foreground hover:bg-muted"
                    title="Clear clinic bulk"
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Add new herb */}
      <div className="flex items-center gap-2 px-3 py-2 border rounded-lg bg-muted/30">
        <Input
          placeholder="Add new herb by name..."
          value={newHerbName}
          onChange={e => setNewHerbName(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') handleAddNewHerb(); }}
          className="h-8 text-sm"
        />
        <Button
          size="sm"
          variant="outline"
          onClick={handleAddNewHerb}
          disabled={!newHerbName.trim() || isAddingHerb}
          className="shrink-0 gap-1"
        >
          <Plus className="h-3.5 w-3.5" />
          {isAddingHerb ? 'Adding...' : 'Add'}
        </Button>
      </div>

      {/* Sticky save bar */}
      <div className="sticky bottom-0 bg-background border-t pt-3 pb-2 flex items-center justify-between gap-4">
        <span className="text-sm text-muted-foreground">
          {changedCount === 0 ? 'No changes' : `${changedCount} change${changedCount !== 1 ? 's' : ''}`}
        </span>
        <div className="flex gap-2">
          <Button variant="outline" onClick={requestExit}>Done</Button>
          <Button onClick={handleSave} disabled={bulkUpsert.isPending || changedCount === 0}>
            {bulkUpsert.isPending ? 'Saving...' : 'Save Stock Count'}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ─── Clinic Bulk View ────────────────────────────────────────────────────────
// A smaller subset of bulk herbs kept on hand at the clinic itself. Herbs get
// here by being moved (transferred) from the main Bulk storage location.

function ClinicBulkView({
  clinicInventory,
  bulkInventory,
  herbs,
  onExit,
}: {
  clinicInventory: InventoryItem[];
  bulkInventory: InventoryItem[];
  herbs: Herb[];
  onExit: () => void;
}) {
  const updateInventory = useUpdateInventory();
  const addInventory = useAddInventory();
  const deleteInventory = useDeleteInventory();
  const addHerb = useAddHerb();
  const { openHerb } = useHerbDetail();
  const { logActivity } = useActivityLog();

  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editQuantity, setEditQuantity] = useState(1);
  const [editNotes, setEditNotes] = useState('');
  const [transferItem, setTransferItem] = useState<InventoryItem | null>(null);
  const [transferQty, setTransferQty] = useState(1);
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [selectedHerbId, setSelectedHerbId] = useState('');
  const [selectedQuantity, setSelectedQuantity] = useState(1);
  const [selectedNotes, setSelectedNotes] = useState('');
  const [herbPickerOpen, setHerbPickerOpen] = useState(false);
  const [herbPickerSearch, setHerbPickerSearch] = useState('');

  const bulkByHerbId = useMemo(() => {
    const map = new Map<string, InventoryItem>();
    for (const item of bulkInventory) map.set(item.herb_id, item);
    return map;
  }, [bulkInventory]);

  const clinicByHerbId = useMemo(() => {
    const map = new Map<string, InventoryItem>();
    for (const item of clinicInventory) map.set(item.herb_id, item);
    return map;
  }, [clinicInventory]);

  const filtered = useMemo(() => {
    return clinicInventory
      .filter(item => {
        if (!search) return true;
        const q = search.toLowerCase();
        return (
          item.herbs?.name?.toLowerCase().includes(q) ||
          item.herbs?.common_name?.toLowerCase().includes(q) ||
          item.herbs?.latin_name?.toLowerCase().includes(q) ||
          item.herbs?.pinyin_name?.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const nameA = a.herbs?.name?.toLowerCase() || '';
        const nameB = b.herbs?.name?.toLowerCase() || '';
        return nameA.localeCompare(nameB);
      });
  }, [clinicInventory, search]);

  const handleStartEdit = (item: InventoryItem) => {
    setEditingId(item.id);
    setEditQuantity(Number(item.quantity ?? 1));
    setEditNotes(item.notes || '');
  };

  const handleSaveEdit = async (item: InventoryItem) => {
    try {
      const herbThreshold = item.herbs?.low_threshold_lb ?? DEFAULT_LOW_THRESHOLD;
      await updateInventory.mutateAsync({
        id: item.id,
        quantity: editQuantity,
        status: calcBulkStatus(editQuantity, herbThreshold),
        notes: editNotes || null,
      });
      setEditingId(null);
      toast.success('Saved');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to save changes');
    }
  };

  const handleDelete = async (id: string) => {
    const item = clinicInventory.find(i => i.id === id);
    await deleteInventory.mutateAsync(id);
    if (item) {
      logActivity({
        type: 'remove',
        herb_id: item.herb_id,
        herbName: item.herbs ? getDisplayName(item.herbs) : 'Unknown',
        location: item.location,
        status: item.status,
        notes: item.notes,
        tincture_started_at: item.tincture_started_at,
        tincture_ready_at: item.tincture_ready_at,
        current_batch_id: item.current_batch_id,
      });
    }
  };

  const handleOpenTransfer = (item: InventoryItem) => {
    const maxQty = Number(item.quantity ?? 0);
    if (maxQty <= 0) return;
    setTransferItem(item);
    setTransferQty(Math.min(1, maxQty));
  };

  const handleTransferToBulk = async () => {
    if (!transferItem) return;
    const currentQty = Number(transferItem.quantity ?? 0);
    if (transferQty <= 0 || transferQty > currentQty) return;

    try {
      const herbThreshold = transferItem.herbs?.low_threshold_lb ?? DEFAULT_LOW_THRESHOLD;
      const newClinicQty = currentQty - transferQty;
      await updateInventory.mutateAsync({
        id: transferItem.id,
        quantity: newClinicQty,
        status: calcBulkStatus(newClinicQty, herbThreshold),
      });

      const existingBulk = bulkByHerbId.get(transferItem.herb_id);
      const newBulkQty = (existingBulk ? Number(existingBulk.quantity ?? 0) : 0) + transferQty;
      const bulkStatus = calcBulkStatus(newBulkQty, herbThreshold);
      if (existingBulk) {
        await updateInventory.mutateAsync({ id: existingBulk.id, quantity: newBulkQty, status: bulkStatus });
      } else {
        await addInventory.mutateAsync({
          herb_id: transferItem.herb_id,
          location: 'bulk',
          quantity: newBulkQty,
          status: bulkStatus,
        });
      }

      toast.success(`Moved ${formatLbs(transferQty)} lb back to Bulk`);
      setTransferItem(null);
      setTransferQty(1);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to move to Bulk');
    }
  };

  const handleAddHerb = async () => {
    if (!selectedHerbId && !herbPickerSearch.trim()) return;

    try {
      let resolvedHerbId = selectedHerbId;
      let createdHerbId: string | null = null;
      if (!resolvedHerbId && herbPickerSearch.trim()) {
        const newHerb = await addHerb.mutateAsync({ name: herbPickerSearch.trim() });
        resolvedHerbId = newHerb.id;
        createdHerbId = newHerb.id;
      }
      if (!resolvedHerbId) return;

      const herbRecord = herbs.find(h => h.id === resolvedHerbId);
      const herbThreshold = herbRecord?.low_threshold_lb ?? DEFAULT_LOW_THRESHOLD;
      const status = calcBulkStatus(selectedQuantity, herbThreshold);
      const existing = clinicByHerbId.get(resolvedHerbId);

      if (existing) {
        await updateInventory.mutateAsync({
          id: existing.id,
          status,
          quantity: selectedQuantity,
          notes: selectedNotes || null,
        });
      } else {
        await addInventory.mutateAsync({
          herb_id: resolvedHerbId,
          location: 'bulk_clinic',
          status,
          quantity: selectedQuantity,
          notes: selectedNotes || undefined,
        });
      }

      setSelectedHerbId('');
      setSelectedQuantity(1);
      setSelectedNotes('');
      setHerbPickerSearch('');
      setIsAddDialogOpen(false);
      toast.success(existing ? 'Clinic Bulk updated' : 'Herb added to Clinic Bulk');
      if (createdHerbId) openHerb(createdHerbId);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to save');
    }
  };

  const handleAddDialogClose = (open: boolean) => {
    setIsAddDialogOpen(open);
    if (!open) {
      setSelectedHerbId('');
      setSelectedQuantity(1);
      setSelectedNotes('');
      setHerbPickerSearch('');
    }
  };

  const selectedHerb = herbs.find(h => h.id === selectedHerbId);
  const selectedHerbExistingClinic = selectedHerbId ? clinicByHerbId.get(selectedHerbId) : undefined;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center gap-3 justify-between">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={onExit}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-green-500/10">
            <Stethoscope className="h-5 w-5 text-green-600" />
          </div>
          <div>
            <h2 className="text-xl font-bold">Clinic Bulk</h2>
            <p className="text-sm text-muted-foreground">
              {clinicInventory.length} herb{clinicInventory.length !== 1 ? 's' : ''} kept at the clinic
            </p>
          </div>
        </div>
        <Dialog open={isAddDialogOpen} onOpenChange={handleAddDialogClose}>
          <DialogTrigger asChild>
            <Button className="gap-2">
              <Plus className="h-4 w-4" />
              Add Herb
            </Button>
          </DialogTrigger>
          <DialogContent className="flex flex-col max-h-[90vh]">
            <DialogHeader className="shrink-0">
              <DialogTitle>Add to Clinic Bulk</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 pt-4 overflow-y-auto pr-1">
              <div className="space-y-2">
                <Label>Herb</Label>
                <Popover open={herbPickerOpen} onOpenChange={setHerbPickerOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      role="combobox"
                      aria-expanded={herbPickerOpen}
                      className="w-full justify-between font-normal"
                    >
                      {selectedHerb
                        ? getDisplayName(selectedHerb)
                        : herbPickerSearch.trim()
                        ? `"${herbPickerSearch.trim()}" (new herb)`
                        : "Search or select an herb..."}
                      <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start" side="bottom">
                    <Command shouldFilter={false}>
                      <CommandInput
                        placeholder="Type to search or add new herb..."
                        value={herbPickerSearch}
                        onValueChange={(v) => {
                          setHerbPickerSearch(v);
                          if (selectedHerbId) setSelectedHerbId('');
                        }}
                      />
                      <CommandList className="max-h-48 overflow-y-auto">
                        {(() => {
                          const q = herbPickerSearch.toLowerCase();
                          const filteredHerbOptions = herbs.filter(h =>
                            !q ||
                            h.name.toLowerCase().includes(q) ||
                            h.common_name?.toLowerCase().includes(q) ||
                            h.latin_name?.toLowerCase().includes(q) ||
                            h.pinyin_name?.toLowerCase().includes(q)
                          );
                          return (
                            <>
                              {filteredHerbOptions.length === 0 && !herbPickerSearch.trim() && (
                                <CommandEmpty>No herbs found.</CommandEmpty>
                              )}
                              <CommandGroup>
                                {filteredHerbOptions.map((herb) => {
                                  const existingClinic = clinicByHerbId.get(herb.id);
                                  return (
                                    <CommandItem
                                      key={herb.id}
                                      value={herb.id}
                                      onSelect={() => {
                                        setSelectedHerbId(herb.id);
                                        setHerbPickerSearch('');
                                        if (existingClinic) setSelectedQuantity(existingClinic.quantity ?? 1);
                                        setHerbPickerOpen(false);
                                      }}
                                    >
                                      <Check
                                        className={cn(
                                          "mr-2 h-4 w-4",
                                          selectedHerbId === herb.id ? "opacity-100" : "opacity-0"
                                        )}
                                      />
                                      {getDisplayName(herb)}
                                      {[herb.common_name, herb.latin_name, herb.pinyin_name]
                                        .filter((n): n is string => !!n && n !== getDisplayName(herb))
                                        .map((n, i) => (
                                          <span key={i} className="ml-1 text-muted-foreground text-xs">({n})</span>
                                        ))}
                                      {existingClinic && (
                                        <span className="ml-auto text-xs text-muted-foreground">{formatLbs(existingClinic.quantity ?? 1)} lb</span>
                                      )}
                                    </CommandItem>
                                  );
                                })}
                                {herbPickerSearch.trim() && filteredHerbOptions.every(h => h.name.toLowerCase() !== herbPickerSearch.toLowerCase()) && (
                                  <CommandItem
                                    value="__create__"
                                    onSelect={() => {
                                      setSelectedHerbId('');
                                      setHerbPickerOpen(false);
                                    }}
                                  >
                                    <Plus className="mr-2 h-4 w-4 text-primary" />
                                    <span>Create <strong>"{herbPickerSearch.trim()}"</strong> as new herb</span>
                                  </CommandItem>
                                )}
                              </CommandGroup>
                            </>
                          );
                        })()}
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
              </div>

              <div className="space-y-2">
                <Label>Quantity (lbs)</Label>
                <Select value={String(selectedQuantity)} onValueChange={(v) => setSelectedQuantity(Number(v))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="0">Out (0 lb)</SelectItem>
                    {LB_OPTIONS.map(lb => (
                      <SelectItem key={lb} value={String(lb)}>{formatLbs(lb)} lb</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Notes (optional)</Label>
                <Textarea
                  placeholder="Add any notes about this herb..."
                  value={selectedNotes}
                  onChange={(e) => setSelectedNotes(e.target.value)}
                  rows={2}
                />
              </div>

              {selectedHerbExistingClinic && (
                <p className="text-xs text-amber-600 dark:text-amber-400">
                  This herb already has {formatLbs(selectedHerbExistingClinic.quantity ?? 0)} lb in Clinic Bulk — saving will update it.
                </p>
              )}

              <Button
                className="w-full"
                onClick={handleAddHerb}
                disabled={(!selectedHerbId && !herbPickerSearch.trim()) || addInventory.isPending || updateInventory.isPending || addHerb.isPending}
              >
                {(addInventory.isPending || updateInventory.isPending || addHerb.isPending)
                  ? 'Saving...'
                  : selectedHerbExistingClinic
                  ? 'Update Clinic Bulk'
                  : !selectedHerbId && herbPickerSearch.trim()
                  ? `Add "${herbPickerSearch.trim()}" to Clinic Bulk`
                  : 'Add to Clinic Bulk'}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      {/* Search */}
      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input placeholder="Search clinic bulk herbs..." value={search} onChange={e => setSearch(e.target.value)} className="pl-9" />
      </div>

      {/* Transfer back to Bulk dialog */}
      <Dialog open={!!transferItem} onOpenChange={(open) => { if (!open) { setTransferItem(null); setTransferQty(1); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ArrowRightLeft className="h-4 w-4 text-amber-600" />
              Move back to Bulk
            </DialogTitle>
          </DialogHeader>
          {transferItem && (
            <div className="space-y-4 pt-2">
              <p className="text-sm text-muted-foreground">
                {transferItem.herbs ? getDisplayName(transferItem.herbs) : ''} — {formatLbs(Number(transferItem.quantity ?? 0))} lb available in Clinic Bulk
              </p>
              <div className="space-y-2">
                <Label>Amount to move (lbs)</Label>
                <Select value={String(transferQty)} onValueChange={(v) => setTransferQty(Number(v))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {LB_OPTIONS.filter(lb => lb <= Number(transferItem.quantity ?? 0)).map(lb => (
                      <SelectItem key={lb} value={String(lb)}>{formatLbs(lb)} lb</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex gap-2 justify-end">
                <Button variant="outline" onClick={() => { setTransferItem(null); setTransferQty(1); }}>Cancel</Button>
                <Button onClick={handleTransferToBulk} disabled={updateInventory.isPending || addInventory.isPending}>
                  Move to Bulk
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Edit dialog */}
      <Dialog open={!!editingId} onOpenChange={(open) => { if (!open) setEditingId(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Clinic Bulk</DialogTitle>
          </DialogHeader>
          {(() => {
            const item = clinicInventory.find(i => i.id === editingId);
            if (!item) return null;
            return (
              <div className="space-y-4 pt-2">
                <div className="space-y-2">
                  <Label>Quantity (lbs)</Label>
                  <Select value={String(editQuantity)} onValueChange={(v) => setEditQuantity(Number(v))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="0">Out (0 lb)</SelectItem>
                      {LB_OPTIONS.map(lb => (
                        <SelectItem key={lb} value={String(lb)}>{formatLbs(lb)} lb</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Notes (optional)</Label>
                  <Textarea placeholder="Notes..." value={editNotes} onChange={(e) => setEditNotes(e.target.value)} rows={2} />
                </div>
                <div className="flex gap-2 justify-end">
                  <Button variant="outline" onClick={() => setEditingId(null)}>Cancel</Button>
                  <Button onClick={() => handleSaveEdit(item)}>Save</Button>
                </div>
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Grid */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {filtered.length === 0 ? (
          <p className="text-sm text-muted-foreground italic col-span-full">
            {search ? 'No matching herbs' : 'No herbs in Clinic Bulk yet. Move some over from Bulk to get started!'}
          </p>
        ) : (
          filtered.map(item => {
            const qty = Number(item.quantity ?? 0);
            const herbThreshold = Number(item.herbs?.low_threshold_lb ?? DEFAULT_LOW_THRESHOLD);
            const isLow = qty > 0 && qty <= herbThreshold;
            const isOut = qty <= 0;
            return (
              <Card
                key={item.id}
                className={cn(
                  "transition-colors",
                  isOut ? "border-red-500/30 bg-red-500/5"
                  : isLow ? "border-yellow-500/30 bg-yellow-500/5"
                  : "border-green-500/30 bg-green-500/5"
                )}
              >
                <CardContent className="px-3 py-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="flex-1 min-w-0">
                      {item.herbs && (
                        <p className="text-sm font-medium truncate leading-tight"><HerbNameButton herb={item.herbs}>{getDisplayName(item.herbs)}</HerbNameButton></p>
                      )}
                    </div>
                    <LbsBadge qty={qty} lowThreshold={herbThreshold} />
                    <Button size="icon" variant="ghost" className="h-7 w-7 shrink-0" onClick={() => handleOpenTransfer(item)} disabled={qty <= 0} title="Move back to Bulk">
                      <ArrowRightLeft className="h-3.5 w-3.5 text-muted-foreground" />
                    </Button>
                    <Button size="icon" variant="ghost" className="h-7 w-7 shrink-0" onClick={() => handleStartEdit(item)}>
                      <Edit2 className="h-3.5 w-3.5 text-muted-foreground" />
                    </Button>
                    <Button size="icon" variant="ghost" className="h-7 w-7 shrink-0" onClick={() => handleDelete(item.id)}>
                      <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
                    </Button>
                  </div>
                  {item.notes && (
                    <p className="text-xs text-muted-foreground mt-1 line-clamp-1">{item.notes}</p>
                  )}
                </CardContent>
              </Card>
            );
          })
        )}
      </div>
    </div>
  );
}
