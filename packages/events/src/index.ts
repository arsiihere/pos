export * from './envelope.js';
export * from './registry.js';
export * from './codecs.js';
export * from './ws.js';
export * from './directory.js';
export * from './events/hub/HubProvisioned.v1.js';
export * from './events/hub/HubStarted.v1.js';
export * from './events/hub/ClockAlarm.v1.js';
export * from './events/hub/StaffDirectoryApplied.v1.js';
export * from './events/hub/StaffDirectoryApplied.v2.js';
export * from './events/hub/AdminBootstrapTokenIssued.v1.js';
export * from './events/hub/AdminBootstrapTokenIssued.v2.js';
export * from './events/hub/DevicePairingTokenGenerated.v1.js';
export * from './events/hub/DevicePaired.v1.js';
export * from './events/hub/DeviceProfileSet.v1.js';
export * from './events/hub/DeviceTokenRotated.v1.js';
export * from './events/hub/DeviceRevoked.v1.js';
export * from './events/hub/DevicePinLockedOut.v1.js';
export * from './events/staff/SessionStarted.v1.js';
export * from './events/staff/SessionEnded.v1.js';
export * from './events/staff/StaffPinLockedOut.v1.js';
export * from './events/staff/PinLockoutCleared.v1.js';
export * from './config.js';
export * from './billing-rules.js'; // 05 §4.5 A-1 (5), 12 DR-3
// ⚠️ 12 v1.3 row A-1: the delivery config wires and the snapshot key
export * from './config-delivery.js';
export * from './config-table-qr.js'; // 02q §5.3
export * from './config-type-prices.js'; // 20 §4
export * from './events/hub/BranchConfigApplied.v1.js';
export * from './events/hub/BusinessDayOpened.v1.js';
export * from './events/hub/BusinessDayOpened.v2.js';
export * from './events/hub/BusinessDayClosed.v1.js';
// 05 §6.29 (row Q-5; integrator ruling S-A (a))
export * from './events/hub/OrdersCarriedOver.v1.js';
export * from './events/hub/OwnerSyncReset.v1.js'; // 07 v0.9.1 §5.2
// 10 v0.19 §5 (Foundation v1.21 E-1): backup and restore; HubUpdated / HubUpdateRolledBack are P2, declared only
export * from './events/hub/BackupCompleted.v1.js';
export * from './events/hub/BackupFailed.v1.js';
export * from './events/hub/HubRestored.v1.js';
export * from './events/hub/RestoreConfirmed.v1.js';
export * from './events/hub/HubUpdated.v1.js';
export * from './events/hub/HubUpdateRolledBack.v1.js';
export * from './events/hub/AdvanceInvoiceNumbers.v1.js'; // 05 v1.0.97 B-1
export * from './events/stock/StockSet.v1.js';
export * from './events/stock/StockSet.v2.js';
export * from './events/stock/StockAdded.v1.js';
export * from './events/stock/StockAdded.v2.js';
export * from './events/stock/ItemMadeUnavailable.v1.js';
export * from './events/stock/ItemMadeAvailable.v1.js';
export * from './admin/restaurant.js';
export * from './admin/owner-auth.js';
export * from './admin/hub.js';
export * from './admin/staff.js';
export * from './admin/menu-variants.js';
export * from './admin/inventory.js';
export * from './admin/recipes.js';
export * from './admin/meal-people.js'; // 08c §6.8
export * from './admin/menu-photos.js'; // 02q §5.4
export * from './admin/table-qr.js'; // 02q §6.6
export * from './admin/delivery-prices.js'; // 08 v1.4.9 §3.7
export * from './admin/stock-shortage.js'; // 16 v0.2 K-9
export * from './admin/stock-money.js'; // 15 v0.4 O-47
export * from './owner-view/owner-day.js'; // 07 v0.9.1 §5.3
export * from './owner-view/push.js'; // 07 v0.9.3 §6.2: the push contract
export * from './alerts.js';
export * from './events/alert/AlertRaised.v1.js';
export * from './events/alert/AlertRaised.v2.js';
export * from './events/alert/AlertRaised.v3.js';
export * from './events/alert/AlertRaised.v4.js';
export * from './events/alert/AlertRaised.v5.js';
export * from './events/alert/AlertRaised.v6.js';
export * from './events/alert/AlertRaised.v7.js'; // 01d v1.3.13 DN-4
export * from './events/alert/AlertRaised.v8.js'; // 01d v1.3.14 DN-7
export * from './events/alert/AlertRaised.v9.js'; // 01d v1.3.15 DN-8
export * from './events/alert/AlertRaised.v10.js'; // ⚠️ 13 v1.0 row D-1 (01d v1.3.43)
export * from './events/alert/AlertRaised.v11.js'; // ⚠️ 12 v1.5 row DR-13 (01d v1.3.45)
export * from './events/alert/AlertRaised.v12.js'; // ⚠️ 05 v1.0.103 FB-13
export * from './events/alert/AlertRaised.v13.js'; // ⚠️ 03b v1.0.55 KR4-5
export * from './events/alert/AttemptSent.v1.js';
export * from './events/alert/EscalationStepped.v1.js';
export * from './events/alert/StepSkipped.v1.js';
export * from './events/alert/RequestAnswered.v1.js';
export * from './events/alert/RequestWithdrawn.v1.js';
export * from './events/alert/RequestSeen.v1.js';
export * from './events/alert/AlertClosed.v1.js';
export * from './events/alert/AlertDelivered.v1.js';
export * from './events/alert/AlertSeen.v1.js';
export * from './events/alert/RequestPinFailed.v1.js';
export * from './events/staff/PresenceSet.v1.js';
export * from './events/order/OrderPlaced.v1.js';
export * from './events/order/OrderLinesAdded.v1.js';
export * from './events/order/ItemAdded.v1.js';
export * from './events/order/ItemReturned.v1.js';
export * from './events/order/ItemStarted.v1.js';
export * from './events/order/ItemDone.v1.js';
export * from './events/order/ItemDoneUndone.v1.js';
export * from './events/order/ItemServed.v1.js';
export * from './events/order/ItemRemoved.v1.js';
export * from './events/order/ItemVoided.v1.js';
export * from './events/order/ItemMovedToStock.v1.js';
export * from './events/order/OrderBoosted.v1.js';
export * from './events/order/OrderHeld.v1.js'; // ⚠️ 02b v1.0.38 S6b
export * from './events/order/HeldOrderSent.v1.js'; // ⚠️ 02b v1.0.38 S6b
export * from './events/order/PassBagReadyChanged.v1.js';
export * from './events/order/PassPointLinesMoved.v1.js';
export * from './events/order/OrderLinesMoved.v1.js'; // 21 §4
export * from './events/order/OrderEmptied.v1.js';
export * from './events/order/LinesPackSet.v1.js';
export * from './events/order/ItemsReleased.v1.js';
export * from './events/order/SlipWarned.v1.js';
export * from './events/order/LinePrioritized.v1.js'; // 03a v1.2.10 §4.2 (STAB-7)
export * from './events/order/OrderFoodServed.v1.js';
export * from './events/order/OrderFoodCleared.v1.js';
export * from './events/order/OrderCancelled.v1.js';
export * from './events/order/LineWeightSet.v1.js';
export * from './events/order/LineComped.v1.js';
// 08 v1.4 Part C §6.7 (C1): the sale-cost fact; in no engine replay list, no device audience
export * from './events/order/OrderCosted.v1.js';
export * from './events/order/OrderContactSet.v1.js';
export * from './events/order/LinePriceSet.v1.js'; // ⚠️ 12 v1.3 CH-2 (02b Q-1 f)
export * from './events/order/OrdersBilled.v1.js';
// ⚠️ Changed by 05 (rows Q-2, Q-4), 02b v1.0.16 §6.19
export * from './events/order/OrdersUnbilled.v1.js';
export * from './events/order/LineCompRemoved.v1.js';
export * from './events/station/FireDispatched.v1.js';
export * from './events/station/ReservationsShifted.v1.js';
export * from './events/station/EngineConfigApplied.v1.js';
export * from './events/station/StationCapacitySet.v1.js';
export * from './events/station/StationPauseSet.v1.js';
export * from './events/stock/StockReserved.v1.js';
export * from './events/stock/StockReleased.v1.js';
export * from './events/stock/StockConsumed.v1.js';
export * from './events/stock/StockTransferredOut.v1.js';
export * from './events/table/TableOpened.v1.js';
export * from './events/table/TableLocked.v1.js';
export * from './events/table/TableLockTouched.v1.js';
export * from './events/table/TableLockReleased.v1.js';
export * from './events/table/TableOrderingStarted.v1.js'; // ⚠️ 02a v1.1.25 DN-78
export * from './events/table/TableOrderingEnded.v1.js'; // ⚠️ 02a v1.1.25 DN-78
export * from './events/table/TableHolderChanged.v1.js';
export * from './events/table/TableMoved.v1.js';
export * from './events/table/TablesMerged.v1.js';
export * from './events/table/TableQrCodeSet.v1.js'; // 02q §5.2
export * from './events/table/GuestBillAsked.v1.js';
export * from './events/table/GuestOrdersPaused.v1.js';
export * from './events/table/SeatingSplit.v1.js';
export * from './events/table/BillRequested.v1.js';
export * from './events/table/TableCleaned.v1.js';
export * from './events/table/BillClosed.v1.js';
export * from './events/table/SeatingReopened.v1.js';
export * from './events/table/TableMarksChanged.v1.js';
export * from './events/table/ZoneStockAdded.v1.js';
export * from './events/table/ZoneStockSet.v1.js';

// 03b §6.22, 03c §6.11 (schema_version 1)
export * from './events/order/ReadyToServe.v1.js';
export * from './events/order/ReadyToServe.v2.js';
export * from './events/order/ReadyToServeUndone.v1.js';
export * from './events/order/Handover.v1.js';
export * from './events/order/ReadyRetargeted.v1.js';
export * from './events/station/LanesSet.v1.js';
export * from './events/hub/StationScreenSet.v1.js';
export * from './events/hub/DeviceRoleSet.v1.js';
export * from './events/order/TicketReprinted.v1.js';
export * from './events/hub/BillRouteSet.v1.js';
export * from './events/hub/PrinterSaved.v1.js';
export * from './events/hub/StationOutputSet.v1.js';
// 02b-TK Tier 1 (L0b): 02b v1.0.25 §6.19
export * from './events/order/UnpaidHandoverApproved.v1.js';
export * from './events/order/OpenOrderBillChanged.v1.js';
// 05 v1.0.35 §6.3a
export * from './events/hub/CartCheckBillPrinted.v1.js';
export * from './admin/billing.js';
export * from './admin/jurisdiction-seeds.js';
export * from './admin/fiscal-adapters/none.js';
export * from './admin/fiscal-adapters/pra.js';

// 05 §6.29 (task 5): bill, shift and hub events (schema_version 1)
export * from './events/bill/BillOpened.v1.js';
export * from './events/bill/ChargeApplied.v1.js';
export * from './events/bill/ChargeRemoved.v1.js';
export * from './events/bill/ServiceChargeSet.v1.js'; // ⚠️ 05 v1.0.41 DB-6
// ⚠️ 05 v1.0.50 S1: the four card-machine events stay readable (R29); nothing writes them any more
export * from './events/bill/CardPaymentStarted.v1.js'; // ⚠️ 05 v1.0.47 QA-10
export * from './events/bill/CardPaymentCleared.v1.js'; // ⚠️ 05 v1.0.47 QA-10
export * from './events/bill/StrayCardChargeRecorded.v1.js'; // ⚠️ 05 v1.0.48 QB-1
export * from './events/bill/CardMachineReleased.v1.js'; // ⚠️ 05 v1.0.49 QC-3
export * from './events/bill/BillTakenOver.v1.js'; // ⚠️ 05 v1.0.50 S2
export * from './events/bill/HeldLinesRemoved.v1.js'; // ⚠️ 05 v1.0.72 QA14-12
export * from './events/bill/UnsentLinesPacked.v1.js'; // ⚠️ 05 v1.0.48 QB-13
export * from './events/bill/CheckBillPrinted.v1.js';
export * from './events/bill/BillSplitsSet.v1.js';
export * from './events/bill/DiscountFrozen.v1.js';
export * from './events/bill/DiscountApplied.v1.js';
export * from './events/bill/DiscountRemoved.v1.js';
export * from './events/bill/PaymentAdded.v1.js';
// ⚠️ 05 v1.0.41 DB-4, DB-5 (owner 2026-11-29 DESK-BUILD)
export * from './events/bill/PaymentVerified.v1.js';
export * from './events/hub/CardSettlementRecorded.v1.js'; // ⚠️ 05 v1.0.50 S1: machine-keyed, readable only (no fold)
export * from './events/hub/CardMethodSettlementRecorded.v1.js'; // ⚠️ 05 v1.0.50 S1: one typed total per card method
export * from './events/bill/PaymentVerified.v2.js'; // 05 v1.0.50 S5
export * from './events/bill/PaymentVerified.v3.js'; // ⚠️ 12r v0.10 §6.3
export * from './events/bill/PaymentRemoved.v1.js';
export * from './events/bill/PaymentRemoved.v2.js'; // 05 v1.0.47 R-Q4
export * from './events/bill/PaymentRemoved.v3.js'; // 05 v1.0.56 L4
export * from './events/bill/BuyerIdWaived.v1.js';
export * from './events/bill/InvoiceFiscalizedLater.v1.js'; // ⚠️ 05 v1.0.101 FB-10
export * from './events/bill/InvoiceIssued.v1.js';
export * from './events/bill/BillReopened.v1.js';
export * from './events/bill/InvoiceCredited.v1.js';
export * from './events/bill/FiscalNumberAssigned.v1.js';
export * from './events/bill/FiscalSubmitRejected.v1.js';
export * from './events/bill/BillClosedEmpty.v1.js';
export * from './events/bill/ItemsReturned.v1.js'; // 05 v1.0.41 DB-12
export * from './events/shift/ShiftOpened.v1.js';
export * from './events/shift/ShiftCounted.v1.js';
export { CashNotes } from './events/shift/count.js';
export * from './events/shift/ShiftCountSkipped.v1.js';
export * from './events/shift/HandoverCounted.v1.js';
export * from './events/shift/ShiftClosed.v1.js';
export * from './events/shift/ShiftVarianceSignedOff.v1.js';
export * from './events/shift/ShiftDifferenceExplained.v1.js'; // 05 v1.0.46 DB-44
export * from './events/shift/PettyCashAdvanced.v1.js';
export * from './events/shift/PettyCashSettled.v1.js';
export * from './events/shift/PettyCashOut.v1.js';
export * from './events/shift/PettyCashIn.v1.js';
export * from './events/shift/PettyCashDropped.v1.js';
export * from './events/shift/DrawerOpened.v1.js';
export * from './events/hub/ZReportIssued.v1.js';
export * from './events/hub/FiscalTokenSet.v1.js';

// 08 v1.4 Part D §5.3 (S1): the inventory stream; in no engine replay list (C3)
export * from './events/inventory/GoodsReceived.v1.js';
export * from './events/inventory/ReceiptPriced.v1.js'; // ⚠️ 08 v1.4.8 E5-1
export * from './events/inventory/StockTransferReceived.v1.js';
export * from './events/inventory/WasteRecorded.v1.js';
export * from './events/customer/parts.js'; // ⚠️ 13 v1.1 §6.0
export * from './events/customer/CustomerCreated.v1.js'; // ⚠️ 13 v1.1 §6.0
export * from './events/customer/CustomerNameSet.v1.js'; // ⚠️ 13 v1.1 §6.0
export * from './events/customer/CustomerPhoneAdded.v1.js'; // ⚠️ 13 v1.1 §6.0
export * from './events/customer/CustomerPhoneRemoved.v1.js'; // ⚠️ 13 v1.1 §6.0
export * from './events/customer/CustomerPrimaryPhoneSet.v1.js'; // ⚠️ 13 v1.1 §6.0
export * from './events/customer/CustomerAddressSaved.v1.js'; // ⚠️ 13 v1.1 §6.0
export * from './events/customer/CustomerAddressRemoved.v1.js'; // ⚠️ 13 v1.1 §6.0
export * from './events/customer/CustomerAddressUsed.v1.js'; // ⚠️ 13 v1.1 §6.0
export * from './events/customer/CustomerBlacklisted.v1.js'; // ⚠️ 13 v1.1 §6.0
export * from './events/customer/CustomerBlacklistLifted.v1.js'; // ⚠️ 13 v1.1 §6.0
export * from './events/customer/OrderCustomerLinked.v1.js'; // ⚠️ 13 v1.1 §6.0
export * from './events/customer/CustomerTagged.v1.js'; // ⚠️ 13 v1.1 §6.0
export * from './events/customer/CustomerUntagged.v1.js'; // ⚠️ 13 v1.1 §6.0
export * from './events/customer/CustomerNoteSet.v1.js'; // ⚠️ 13 v1.1 §6.0
export * from './events/customer/CustomerBirthdaySet.v1.js'; // ⚠️ 13 v1.1 §6.0
export * from './events/customer/CustomerArchived.v1.js'; // ⚠️ 13 v1.1 §6.0
// ⚠️ 12 v1.3 §6.1 (row D-1): the two permit-approval events (the rest of 12's events land with task 4)
export * from './events/delivery/BlacklistedCodApproved.v1.js';
export * from './events/delivery/RiderShortApproved.v1.js';
// ⚠️ 12 v1.3 §6.1 (§11 task 4): the delivery P events
export * from './events/delivery/DeliveryDetailsSet.v1.js';
export * from './events/delivery/DeliveryAddressSet.v1.js';
export * from './events/delivery/TripDispatched.v1.js';
export * from './events/delivery/DeliveryDelivered.v1.js';
export * from './events/delivery/DeliveryCameBack.v1.js';
export * from './events/delivery/DeliveryBagChecked.v1.js'; // 12r v0.9 RC-8
export * from './events/delivery/DoorPaymentRecorded.v1.js'; // 12r v0.10 §6.3
export * from './events/delivery/DoorPaymentReturned.v1.js';
export * from './events/delivery/DoorPaymentChargedToRider.v1.js';
export * from './events/delivery/DoorPaymentChargeLifted.v1.js';
export * from './events/delivery/DoorPaymentResolved.v1.js';
export * from './events/delivery/BlacklistedCodUsed.v1.js';
export * from './events/delivery/RiderSettled.v1.js';
export * from './events/delivery/RiderShortBooked.v1.js';
export * from './events/delivery/RiderShortRepaid.v1.js';
export * from './events/delivery/RiderShortWrittenOff.v1.js';
// ⚠️ 12 v1.5 DR-5, DR-6, DR-7, DR-15
export * from './events/delivery/DeliveryAreaPauseSet.v1.js';
export * from './events/delivery/RiderSlipReprinted.v1.js';
export * from './events/delivery/DeliveryPayPlanSet.v1.js';
export * from './events/delivery/RiderMarkedIn.v1.js';
export * from './events/delivery/RiderMarkedOut.v1.js';
export { type CookedReach, type Reach as InventoryReach } from './events/inventory/parts.js';
export * from './events/inventory/CountRecorded.v1.js';
export * from './events/inventory/InventoryEntryReversed.v1.js';
export * from './events/inventory/DailySheetClosed.v1.js';
// 08 v1.4 Part D §4.2, §6: TodaysCostWire, the command payloads / results and the device query wires
export * from './inventory/wire.js';
export * from './suppliers/wire.js';
export * from './suppliers/petty-joins.js'; // ⚠️ 15 v0.3 §3.5
export * from './purchase/wire.js';
export * from './suppliers/push.js';
export * from './admin/suppliers.js';
export * from './admin/stock-ordering.js'; // 15 v0.3 O-1, O-3
export * from './events/supplier/parts.js'; // ⚠️ 14 v0.3 §5
export * from './events/supplier/SupplierAdded.v1.js'; // ⚠️ 14 v0.3 §5
export * from './events/supplier/SupplierOpeningEntered.v1.js'; // ⚠️ 14 v0.3 §5
export * from './events/supplier/SupplierBillAdded.v1.js'; // ⚠️ 14 v0.3 §5
export * from './events/supplier/SupplierBillReduced.v1.js'; // ⚠️ 14 v0.3 §5
export * from './events/supplier/SupplierPaid.v1.js'; // ⚠️ 14 v0.3 §5
export * from './events/supplier/SupplierMoneyBack.v1.js'; // ⚠️ 14 v0.3 §5
export * from './events/supplier/SupplierEntryUndone.v1.js'; // ⚠️ 14 v0.3 §5
export * from './events/supplier/SupplierBillMarked.v1.js'; // ⚠️ 14 v0.3 §5
export * from './events/supplier/SupplierBalanceAgreed.v1.js'; // ⚠️ 14 v0.3 §3.9 (7B)
export * from './events/supplier/DeliverySupplierChanged.v1.js'; // ⚠️ 14 v0.3 §5
export * from './events/purchase/parts.js'; // ⚠️ 15 v0.3 §5
export * from './events/purchase/PurchaseOrderSent.v1.js'; // ⚠️ 15 v0.3 §5
export * from './events/purchase/PurchaseOrderMoved.v1.js'; // ⚠️ 15 v0.3 §5
export * from './events/purchase/PurchaseOrderLinesClosed.v1.js'; // ⚠️ 15 v0.3 §5
export * from './events/purchase/PettyCashJoined.v1.js'; // ⚠️ 15 v0.3 O-31
export * from './events/purchase/PettyCashUnjoined.v1.js'; // ⚠️ 15 v0.3 O-33
export * from './forms/schema.js'; // ⚠️ 17 v0.4 §3
export * from './forms/wire.js'; // ⚠️ 17 v0.4 §5
export * from './forms/owner-day.js'; // ⚠️ 17 v0.4 §6
export * from './admin/forms.js'; // ⚠️ 17 v0.4 §6
export * from './admin/type-prices.js'; // 20 §4
export * from './events/form/parts.js'; // ⚠️ 17 v0.4 §4
export * from './events/form/DayFormsTaken.v1.js'; // ⚠️ 17 v0.4 §4
export * from './events/form/FormFieldAnswered.v1.js'; // ⚠️ 17 v0.4 §4
export * from './events/form/FormSubmitted.v1.js'; // ⚠️ 17 v0.4 §4
export * from './rider-relay/wire.js'; // ⚠️ 12r v0.9 §6.12
export * from './admin/rules.js'; // 23 v0.2 §3
