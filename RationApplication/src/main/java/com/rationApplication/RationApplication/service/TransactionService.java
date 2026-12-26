package com.rationApplication.RationApplication.service;

import com.rationApplication.RationApplication.entity.Beneficiary;
import com.rationApplication.RationApplication.entity.Scheme;
import com.rationApplication.RationApplication.entity.Transaction;
import com.rationApplication.RationApplication.entity.User;
import com.rationApplication.RationApplication.enums.SchemeType;
import com.rationApplication.RationApplication.enums.Status;
import com.rationApplication.RationApplication.repository.BeneficiaryRepository;
import com.rationApplication.RationApplication.repository.SchemeRepository;
import com.rationApplication.RationApplication.repository.TransactionRepository;
import com.rationApplication.RationApplication.repository.UserRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.YearMonth;
import java.util.*;

@Service
@Slf4j
public class TransactionService {

    @Autowired
    private TransactionRepository transactionRepository;

    @Autowired
    private BeneficiaryRepository beneficiaryRepository;

    @Autowired
    private SchemeRepository schemeRepository;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private EmailService emailService;


    @Transactional
    public Transaction processTransaction(String beneficiaryUsername, String aadhaarNumber,
                                          boolean useOthersScheme, String stateDistrictCode,
                                          String distributorUsername) throws Exception {
        return processTransaction(beneficiaryUsername, aadhaarNumber, useOthersScheme, stateDistrictCode, distributorUsername, "FACE");
    }

    public Transaction processTransaction(String beneficiaryUsername, String aadhaarNumber,
                                          boolean useOthersScheme, String stateDistrictCode,
                                          String distributorUsername, String verificationMethod) throws Exception {
        try {
            log.info("[TRANSACTION] Starting for: {}, useOthersScheme: {}", beneficiaryUsername, useOthersScheme);

            YearMonth currentMonth = YearMonth.now();

            Beneficiary beneficiary = beneficiaryRepository.findByUsername(beneficiaryUsername);
            if (beneficiary == null) {
                throw new IllegalArgumentException("Beneficiary not found");
            }

            if (beneficiary.getTransactions() != null) {
                for (Transaction tx : beneficiary.getTransactions()) {
                    if (tx != null && tx.getDateOfTransaction() != null) {
                        YearMonth txMonth = YearMonth.from(tx.getDateOfTransaction());
                        if (txMonth.equals(currentMonth)) {
                            throw new IllegalArgumentException("Beneficiary already claimed ration for " + currentMonth);
                        }
                    }
                }
            }

            log.info("[TRANSACTION] Beneficiary found with income: {}", beneficiary.getAnnualIncome());

            SchemeType applicableScheme;
            if (useOthersScheme) {
                applicableScheme = SchemeType.OTHERS;
                log.info("[SCHEME] Using OTHERS scheme (distributor choice)");
            } else {
                applicableScheme = determineSchemeByIncome(beneficiary.getAnnualIncome());
                log.info("[SCHEME] Using income-based scheme: {}", applicableScheme);
            }

            Scheme scheme = getSchemeByTypeAndDistrict(applicableScheme, stateDistrictCode);
            if (scheme == null) {
                throw new IllegalArgumentException("No scheme configuration found");
            }

            log.info("[SCHEME] Scheme: {}", scheme.getSchemeName());

            AllocationResult allocation = calculateAllocation(beneficiary, scheme, useOthersScheme, stateDistrictCode);

            Transaction transaction = new Transaction();
            transaction.setBeneficiaryUsername(beneficiaryUsername);
            transaction.setDateOfTransaction(LocalDateTime.now());  // Just use current date/time
            transaction.setAadhaarNumber(aadhaarNumber);
            boolean isFace = verificationMethod == null || "FACE".equalsIgnoreCase(verificationMethod) || "Face Verification".equalsIgnoreCase(verificationMethod);
            transaction.setFaceVerified(isFace);
            transaction.setVerificationMethod(isFace ? "Face Verification" : "Email OTP");
            transaction.setDistributorUsername(distributorUsername);
            transaction.setStatus(Status.COMPLETED);
            transaction.setCreatedAt(System.currentTimeMillis());

            transaction.setSuppliesName(allocation.suppliesName);
            transaction.setSuppliesWeight(allocation.suppliesWeight);
            transaction.setCostPerSupplies(allocation.costPerSupplies);

            transactionRepository.save(transaction);
            log.info("[TRANSACTION] Saved with ID: {}", transaction.getId());

            if (beneficiary.getTransactions() == null) {
                beneficiary.setTransactions(new ArrayList<>());
            }
            beneficiary.getTransactions().add(transaction);
            beneficiaryRepository.save(beneficiary);

            if (beneficiary.getEmail() != null && !beneficiary.getEmail().isEmpty()) {
                StringBuilder suppliesStr = new StringBuilder("<ul>");
                for (int i = 0; i < allocation.suppliesName.size(); i++) {
                    suppliesStr.append("<li>").append(allocation.suppliesName.get(i))
                               .append(": ").append(allocation.suppliesWeight.get(i)).append(" kg (Rs ")
                               .append(allocation.costPerSupplies.get(i)).append(")</li>");
                }
                suppliesStr.append("</ul>");

                String emailBody = "<p>Dear " + beneficiary.getUsername() + ",</p>" +
                        "<div class='alert-box' style='border-left: 4px solid #16a34a; background: #f0fdf4;'>" +
                        "<p>Your ration allocation for <strong>" + currentMonth + "</strong> has been successfully processed.</p>" +
                        "</div>" +
                        "<p><strong>Transaction ID:</strong> " + transaction.getId() + "</p>" +
                        "<p><strong>Total Paid:</strong> ₹" + allocation.totalCost + "</p>" +
                        "<p><strong>Allocated Supplies:</strong></p>" + suppliesStr.toString() +
                        "<p>Thank you for using the Smart-Ration system.</p>";

                emailService.sendEmail(beneficiary.getEmail(), "Ration Allocation Successful", emailBody);
            }

            return transaction;

        } catch (IllegalArgumentException e) {
            throw e;
        } catch (Exception e) {
            log.error("[TRANSACTION] Error: {}", e.getMessage());
            throw new RuntimeException("Transaction failed: " + e.getMessage());
        }
    }

    // DETERMINE SCHEME BY INCOME
    private SchemeType determineSchemeByIncome(Integer annualIncome) {
        if (annualIncome == null || annualIncome == 0) {
            return SchemeType.ANNUAL_INCOME_LESS_THAN_3_LAKH;
        }

        if (annualIncome < 300000) {
            return SchemeType.ANNUAL_INCOME_LESS_THAN_3_LAKH;
        } else if (annualIncome >= 300000 && annualIncome < 600000) {
            return SchemeType.ANNUAL_INCOME_IN_BETWEEN_3_AND_6;
        } else {
            return SchemeType.ANNUAL_INCOME_MORE_THAN_6;
        }
    }

    // GET SCHEME BY TYPE AND DISTRICT
    private Scheme getSchemeByTypeAndDistrict(SchemeType schemeType, String stateDistrictCode) {
        try {
            log.info("[SCHEME] Fetching scheme - Type: {}, District: {}", schemeType, stateDistrictCode);

            List<Scheme> allSchemes = schemeRepository.findAll();

            for (Scheme scheme : allSchemes) {
                if (scheme.getSchemeType() == schemeType &&
                        scheme.getStateDistrictCode().equals(stateDistrictCode)) {
                    log.info("[SCHEME] Found matching scheme: {}", scheme.getSchemeName());
                    return scheme;
                }
            }

            log.warn("[SCHEME] No scheme found matching type: {} and district: {}", schemeType, stateDistrictCode);
            return null;
        } catch (Exception e) {
            log.error("[SCHEME] Error fetching scheme: {}", e.getMessage());
            return null;
        }
    }

    // CALCULATE ALLOCATION - MAIN LOGIC
    private AllocationResult calculateAllocation(Beneficiary beneficiary, Scheme scheme,
                                                 boolean useOthersScheme, String stateDistrictCode) throws Exception {

        log.info("[ALLOCATION] Starting allocation calculation, useOthersScheme: {}", useOthersScheme);

        AllocationResult result = new AllocationResult();
        result.suppliesName = new ArrayList<>();
        result.suppliesWeight = new ArrayList<>();
        result.costPerSupplies = new ArrayList<>();
        result.totalCost = 0;

        // STEP 1: SEPARATE CHILDREN (<5) FROM ADULTS
        int adultCount = 0;
        int childCount = 0;

        if (beneficiary.getMembers() != null) {
            for (com.rationApplication.RationApplication.entity.Aadhaar member : beneficiary.getMembers()) {
                int age = calculateAge(member.getDateOfBirth());
                if (age < 5) {
                    childCount++;
                    log.info("[CHILD] Age {}: {}", age, member.getName());
                } else {
                    adultCount++;
                    log.info("[ADULT] Age {}: {}", age, member.getName());
                }
            }
        }

        log.info("[ALLOCATION] Adults: {}, Children (<5): {}", adultCount, childCount);

        // STEP 2: ALLOCATE FOR CHILDREN USING CHILD SCHEME
        Scheme childScheme = null;
        if (childCount > 0) {
            childScheme = getSchemeByTypeAndDistrict(SchemeType.CHILD_SCHEME, stateDistrictCode);
        }

        if (childCount > 0 && childScheme != null) {
            log.info("[CHILD] Allocating using CHILD_SCHEME");
            for (int i = 0; i < childScheme.getSuppliesName().size(); i++) {
                String supplyName = childScheme.getSuppliesName().get(i);
                float perPersonQty = childScheme.getSupplyPerPerson().get(i);
                float cost = childScheme.getSuppliesCost().get(i);

                float totalQty = perPersonQty * childCount;
                float totalCost = totalQty * cost;

                result.suppliesName.add(supplyName);
                result.suppliesWeight.add(totalQty);
                result.costPerSupplies.add(totalCost);
                result.totalCost += totalCost;

                log.info("[CHILD] {}: {} × {} = {} kg, Rs {}", supplyName, perPersonQty, childCount, totalQty, totalCost);
            }
        }

        // STEP 3: ALLOCATE FOR ADULTS
        if (adultCount > 0) {
            log.info("[ADULT] Allocating for {} adults using scheme: {}", adultCount, scheme.getSchemeName());

            for (int i = 0; i < scheme.getSuppliesName().size(); i++) {
                String supplyName = scheme.getSuppliesName().get(i);
                float perPersonQty = scheme.getSupplyPerPerson().get(i);
                float cost = scheme.getSuppliesCost().get(i);

                float totalQty = perPersonQty * adultCount;
                float totalCost = totalQty * cost;

                int existingIdx = result.suppliesName.indexOf(supplyName);
                if (existingIdx >= 0) {
                    result.suppliesWeight.set(existingIdx, result.suppliesWeight.get(existingIdx) + totalQty);
                    result.costPerSupplies.set(existingIdx, result.costPerSupplies.get(existingIdx) + totalCost);
                    log.info("[ADULT] {} (ADD): {} × {} = {} kg, Rs {}", supplyName, perPersonQty, adultCount, totalQty, totalCost);
                } else {
                    result.suppliesName.add(supplyName);
                    result.suppliesWeight.add(totalQty);
                    result.costPerSupplies.add(totalCost);
                    log.info("[ADULT] {} (NEW): {} × {} = {} kg, Rs {}", supplyName, perPersonQty, adultCount, totalQty, totalCost);
                }
                result.totalCost += totalCost;
            }
        }

        // STEP 4: IF CHECKBOX CHECKED, ADD OTHERS SCHEME SUPPLIES TOO
        if (useOthersScheme) {
            log.info("[OTHERS] Adding OTHERS scheme supplies to existing allocation");

            Scheme othersScheme = getSchemeByTypeAndDistrict(SchemeType.OTHERS, stateDistrictCode);

            if (othersScheme != null) {
                // Add Others scheme supplies to EVERYONE (children + adults)
                int totalMembers = adultCount + childCount;

                for (int i = 0; i < othersScheme.getSuppliesName().size(); i++) {
                    String supplyName = othersScheme.getSuppliesName().get(i);
                    float perPersonQty = othersScheme.getSupplyPerPerson().get(i);
                    float cost = othersScheme.getSuppliesCost().get(i);

                    float totalQty = perPersonQty * totalMembers;
                    float totalCost = totalQty * cost;

                    int existingIdx = result.suppliesName.indexOf(supplyName);
                    if (existingIdx >= 0) {
                        // Supply already exists, add to it
                        result.suppliesWeight.set(existingIdx, result.suppliesWeight.get(existingIdx) + totalQty);
                        result.costPerSupplies.set(existingIdx, result.costPerSupplies.get(existingIdx) + totalCost);
                        log.info("[OTHERS] {} (ADD): {} × {} = {} kg, Rs {}", supplyName, perPersonQty, totalMembers, totalQty, totalCost);
                    } else {
                        // New supply from Others scheme
                        result.suppliesName.add(supplyName);
                        result.suppliesWeight.add(totalQty);
                        result.costPerSupplies.add(totalCost);
                        log.info("[OTHERS] {} (NEW): {} × {} = {} kg, Rs {}", supplyName, perPersonQty, totalMembers, totalQty, totalCost);
                    }
                    result.totalCost += totalCost;
                }
            } else {
                log.warn("[OTHERS] OTHERS scheme not found for district");
            }
        }

        log.info("[ALLOCATION] Final: {} supplies, Total: Rs {}", result.suppliesName.size(), result.totalCost);
        return result;
    }

    // CALCULATE AGE FROM DOB
    private int calculateAge(java.time.LocalDate dateOfBirth) {
        if (dateOfBirth == null) return 0;
        return (int) java.time.temporal.ChronoUnit.YEARS.between(dateOfBirth, java.time.LocalDate.now());
    }

    public List<Transaction> getTransactionsByBeneficiary(String beneficiaryUsername) {
        try {
            return transactionRepository.findByBeneficiaryUsername(beneficiaryUsername);
        } catch (Exception e) {
            log.error("Error getting transactions for beneficiary: {}", e.getMessage());
            return new ArrayList<>();
        }
    }

    public List<Transaction> getTransactionsByMonth(YearMonth month) {
        try {
            return transactionRepository.findByTransactionMonth(month);
        } catch (Exception e) {
            log.error("Error getting transactions by month: {}", e.getMessage());
            return new ArrayList<>();
        }
    }

    public boolean hasClaimedThisMonth(String beneficiaryUsername) {
        try {
            if (beneficiaryUsername == null || beneficiaryUsername.isBlank()) {
                return false;
            }
            YearMonth currentMonth = YearMonth.now();

            Beneficiary beneficiary = beneficiaryRepository.findByUsername(beneficiaryUsername);
            if (beneficiary != null && hasClaimedInMonth(beneficiary, currentMonth)) {
                return true;
            }

            List<Transaction> txs = transactionRepository.findByBeneficiaryUsername(beneficiaryUsername);
            if (txs != null) {
                for (Transaction tx : txs) {
                    if (tx != null && tx.getDateOfTransaction() != null
                            && YearMonth.from(tx.getDateOfTransaction()).equals(currentMonth)) {
                        return true;
                    }
                }
            }

            Transaction legacyTx = transactionRepository
                    .findByBeneficiaryUsernameAndTransactionMonthAndIsUsedTrue(
                            beneficiaryUsername, currentMonth);
            return legacyTx != null;
        } catch (Exception e) {
            log.error("Error checking monthly claim: {}", e.getMessage());
            return false;
        }
    }

    public List<Transaction> getTransactionsByDistributor(String distributorUsername) {
        try {
            return transactionRepository.findByDistributorUsername(distributorUsername);
        } catch (Exception e) {
            log.error("Error getting transactions by distributor: {}", e.getMessage());
            return new ArrayList<>();
        }
    }

    public List<Transaction> getTransactionsByRegion(String stateDistrictCode) {
        try {
            return transactionRepository.findByRegion(stateDistrictCode);
        } catch (Exception e) {
            log.error("Error getting transactions by region: {}", e.getMessage());
            return new ArrayList<>();
        }
    }

    public List<Transaction> getUnsyncedTransactions() {
        try {
            return transactionRepository.findUnsyncedTransactions();
        } catch (Exception e) {
            log.error("Error getting unsynced transactions: {}", e.getMessage());
            return new ArrayList<>();
        }
    }

    public void markAsSynced(String transactionId) {
        try {
            var transaction = transactionRepository.findById(transactionId);
            if (transaction.isPresent()) {
                transaction.get().setIsSynced(true);
                transactionRepository.save(transaction.get());
                log.info("Transaction marked as synced: {}", transactionId);
            }
        } catch (Exception e) {
            log.error("Error marking transaction as synced: {}", e.getMessage());
        }
    }

    public Transaction getTransactionByReceiptNumber(String receiptNumber) {
        try {
            return transactionRepository.findByReceiptNumber(receiptNumber).orElse(null);
        } catch (Exception e) {
            log.error("Error getting transaction by receipt number: {}", e.getMessage());
            return null;
        }
    }

    public long getTransactionCount(String beneficiaryUsername) {
        try {
            return transactionRepository.countByBeneficiaryUsername(beneficiaryUsername);
        } catch (Exception e) {
            log.error("Error counting transactions: {}", e.getMessage());
            return 0;
        }
    }

    /**
     * Computes live operational metrics for the distributor sidebar summary:
     * today's/monthly/all-time served counts & ration weights, pending monthly verifications,
     * and remaining monthly district commodity quota based on active schemes and unclaimed beneficiaries.
     */
    public Map<String, Object> getDistributorTodaySummary(String distributorUsername) {
        Map<String, Object> summary = new HashMap<>();

        User distributor = userRepository.findByUsername(distributorUsername);
        String stateDistrictCode = distributor != null ? distributor.getStateDistrictCode() : null;

        List<Transaction> distributorTransactions = transactionRepository.findByDistributorUsername(distributorUsername);
        if (distributorTransactions == null) {
            distributorTransactions = Collections.emptyList();
        }

        LocalDate today = LocalDate.now();
        YearMonth currentMonth = YearMonth.now();

        Set<String> todayBeneficiaries = new HashSet<>();
        Set<String> monthBeneficiaries = new HashSet<>();
        Set<String> totalBeneficiaries = new HashSet<>();
        double todayRationKg = 0.0;
        double monthRationKg = 0.0;
        double totalRationKg = 0.0;

        for (Transaction tx : distributorTransactions) {
            if (tx == null) continue;

            double txWeight = sumWeights(tx.getSuppliesWeight());
            totalRationKg += txWeight;
            if (tx.getBeneficiaryUsername() != null) {
                totalBeneficiaries.add(tx.getBeneficiaryUsername());
            }

            if (tx.getDateOfTransaction() != null) {
                LocalDate txDate = tx.getDateOfTransaction().toLocalDate();
                YearMonth txMonth = YearMonth.from(tx.getDateOfTransaction());

                if (txDate.isEqual(today)) {
                    todayRationKg += txWeight;
                    if (tx.getBeneficiaryUsername() != null) {
                        todayBeneficiaries.add(tx.getBeneficiaryUsername());
                    }
                }
                if (txMonth.equals(currentMonth)) {
                    monthRationKg += txWeight;
                    if (tx.getBeneficiaryUsername() != null) {
                        monthBeneficiaries.add(tx.getBeneficiaryUsername());
                    }
                }
            }
        }

        int pendingMonthlyClaims = 0;
        int unverifiedCount = 0;
        int totalDistrictBeneficiaries = 0;
        Map<String, Double> remainingStockMap = new LinkedHashMap<>();

        if (stateDistrictCode != null && !stateDistrictCode.isEmpty()) {
            List<Beneficiary> districtBeneficiaries = beneficiaryRepository.findByStateDistrictCode(stateDistrictCode);
            if (districtBeneficiaries == null) {
                districtBeneficiaries = Collections.emptyList();
            }
            totalDistrictBeneficiaries = districtBeneficiaries.size();

            List<Scheme> districtSchemes = schemeRepository.findByStateDistrictCode(stateDistrictCode);
            if (districtSchemes == null) {
                districtSchemes = Collections.emptyList();
            }

            Map<SchemeType, Scheme> schemeByType = new HashMap<>();
            for (Scheme s : districtSchemes) {
                if (s != null && s.getSchemeType() != null) {
                    schemeByType.put(s.getSchemeType(), s);
                    if (s.getSchemeType() != SchemeType.OTHERS && s.getSuppliesName() != null) {
                        for (String name : s.getSuppliesName()) {
                            if (name != null && !name.isBlank()) {
                                remainingStockMap.putIfAbsent(name, 0.0);
                            }
                        }
                    }
                }
            }
            if (remainingStockMap.isEmpty()) {
                for (Scheme s : districtSchemes) {
                    if (s != null && s.getSuppliesName() != null) {
                        for (String name : s.getSuppliesName()) {
                            if (name != null && !name.isBlank()) {
                                remainingStockMap.putIfAbsent(name, 0.0);
                            }
                        }
                    }
                }
            }

            Set<String> claimedThisMonth = new HashSet<>(monthBeneficiaries);
            for (Beneficiary b : districtBeneficiaries) {
                if (b != null && hasClaimedInMonth(b, currentMonth)) {
                    claimedThisMonth.add(b.getUsername());
                }
            }

            for (Beneficiary b : districtBeneficiaries) {
                if (b == null) continue;
                if (!b.isUserActive()) {
                    unverifiedCount++;
                    continue;
                }
                if (claimedThisMonth.contains(b.getUsername())) {
                    continue;
                }

                pendingMonthlyClaims++;
                accumulateBeneficiaryEntitlement(b, schemeByType, remainingStockMap);
            }
        }

        Map<String, Double> roundedStock = new LinkedHashMap<>();
        for (Map.Entry<String, Double> entry : remainingStockMap.entrySet()) {
            roundedStock.put(entry.getKey(), roundTwoDecimals(entry.getValue()));
        }

        String stockAvailableText = formatStockSummary(roundedStock, true);
        String stockAvailableFullText = formatStockSummary(roundedStock, false);

        long regionDistributors = 0L;
        if (stateDistrictCode != null && !stateDistrictCode.isBlank()) {
            regionDistributors = userRepository.countByRolesContainsAndStateDistrictCode("DISTRIBUTOR", stateDistrictCode);
        }

        String fullName = (distributor != null && distributor.getFullName() != null && !distributor.getFullName().isBlank())
                ? distributor.getFullName()
                : distributorUsername;

        summary.put("success", true);
        summary.put("distributorUsername", distributorUsername);
        summary.put("fullName", fullName);
        summary.put("stateDistrictCode", stateDistrictCode != null ? stateDistrictCode : "");
        summary.put("todayBeneficiariesServed", todayBeneficiaries.size());
        summary.put("monthBeneficiariesServed", monthBeneficiaries.size());
        summary.put("totalBeneficiariesServed", totalBeneficiaries.size());
        summary.put("todayRationDistributed", roundTwoDecimals(todayRationKg));
        summary.put("monthRationDistributed", roundTwoDecimals(monthRationKg));
        summary.put("totalRationDistributed", roundTwoDecimals(totalRationKg));
        summary.put("regionDistributors", regionDistributors);
        summary.put("pendingVerifications", pendingMonthlyClaims + unverifiedCount);
        summary.put("pendingMonthlyClaims", pendingMonthlyClaims);
        summary.put("unverifiedBeneficiaries", unverifiedCount);
        summary.put("totalDistrictBeneficiaries", totalDistrictBeneficiaries);
        summary.put("remainingStock", roundedStock);
        summary.put("stockAvailableText", stockAvailableText);
        summary.put("stockAvailableFullText", stockAvailableFullText);

        return summary;
    }

    private double sumWeights(List<Float> weights) {
        if (weights == null) return 0.0;
        double sum = 0.0;
        for (Float w : weights) {
            if (w != null) sum += w;
        }
        return sum;
    }

    private boolean hasClaimedInMonth(Beneficiary beneficiary, YearMonth month) {
        if (beneficiary.getTransactions() == null) return false;
        for (Transaction tx : beneficiary.getTransactions()) {
            if (tx != null && tx.getDateOfTransaction() != null
                    && YearMonth.from(tx.getDateOfTransaction()).equals(month)) {
                return true;
            }
        }
        return false;
    }

    private void accumulateBeneficiaryEntitlement(Beneficiary beneficiary,
                                                  Map<SchemeType, Scheme> schemeByType,
                                                  Map<String, Double> stockMap) {
        if (beneficiary.getMembers() == null || beneficiary.getMembers().isEmpty()) {
            return;
        }
        int adultCount = 0;
        int childCount = 0;
        for (com.rationApplication.RationApplication.entity.Aadhaar member : beneficiary.getMembers()) {
            if (member == null) continue;
            if (calculateAge(member.getDateOfBirth()) < 5) {
                childCount++;
            } else {
                adultCount++;
            }
        }

        if (childCount > 0) {
            addSchemeSupplies(schemeByType.get(SchemeType.CHILD_SCHEME), childCount, stockMap);
        }
        if (adultCount > 0) {
            SchemeType adultType = determineSchemeByIncome(beneficiary.getAnnualIncome());
            addSchemeSupplies(schemeByType.get(adultType), adultCount, stockMap);
        }
    }

    private void addSchemeSupplies(Scheme scheme, int memberCount, Map<String, Double> stockMap) {
        if (scheme == null || scheme.getSuppliesName() == null || scheme.getSupplyPerPerson() == null) {
            return;
        }
        int count = Math.min(scheme.getSuppliesName().size(), scheme.getSupplyPerPerson().size());
        for (int i = 0; i < count; i++) {
            String supplyName = scheme.getSuppliesName().get(i);
            Float perPerson = scheme.getSupplyPerPerson().get(i);
            if (supplyName == null || supplyName.isBlank() || perPerson == null) continue;
            stockMap.put(supplyName, stockMap.getOrDefault(supplyName, 0.0) + (perPerson * memberCount));
        }
    }

    private double roundTwoDecimals(double val) {
        return Math.round(val * 100.0) / 100.0;
    }

    private String formatWeight(double kg) {
        double rounded = roundTwoDecimals(kg);
        if (Math.abs(rounded - Math.rint(rounded)) < 1e-6) {
            return String.valueOf((long) Math.rint(rounded));
        }
        return String.format(Locale.US, "%.2f", rounded).replaceAll("0+$", "").replaceAll("\\.$", "");
    }

    private String formatStockSummary(Map<String, Double> stockMap, boolean compact) {
        if (stockMap == null || stockMap.isEmpty()) {
            return "No active stock";
        }
        List<Map.Entry<String, Double>> entries = new ArrayList<>(stockMap.entrySet());
        if (compact && entries.size() > 2) {
            entries.sort((a, b) -> Double.compare(b.getValue() > 0 ? 1 : 0, a.getValue() > 0 ? 1 : 0));
        }

        int limit = compact ? Math.min(2, entries.size()) : entries.size();
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < limit; i++) {
            if (i > 0) sb.append(", ");
            Map.Entry<String, Double> e = entries.get(i);
            sb.append(e.getKey()).append(" ").append(formatWeight(e.getValue())).append("kg");
        }
        if (compact && entries.size() > 2) {
            sb.append(" +").append(entries.size() - 2);
        }
        return sb.toString();
    }


    public Map<String, Object> getDistributorAnalytics(String distributorUsername) {
        Map<String, Object> analytics = new HashMap<>();
        List<Transaction> transactions = transactionRepository.findByDistributorUsername(distributorUsername);
        if (transactions == null) {
            transactions = new ArrayList<>();
        }

        int totalTransactions = transactions.size();
        Set<String> uniqueBeneficiaries = new HashSet<>();
        double totalRevenue = 0.0;
        double totalQuantity = 0.0;
        int faceCount = 0;
        int otpCount = 0;

        // Commodity breakdown: name -> {totalWeight, totalRevenue, count}
        Map<String, Map<String, Object>> commodityMap = new LinkedHashMap<>();

        // Scheme breakdown: schemeType -> count
        Map<String, Integer> schemeCountMap = new LinkedHashMap<>();
        Map<String, String> schemeNameMap = new HashMap<>();

        for (Transaction tx : transactions) {
            if (tx.getBeneficiaryUsername() != null && !tx.getBeneficiaryUsername().isEmpty()) {
                uniqueBeneficiaries.add(tx.getBeneficiaryUsername());
            }

            // Verification method
            String vMethod = tx.getVerificationMethod();
            if (vMethod != null && (vMethod.equalsIgnoreCase("Face Verification") || vMethod.equalsIgnoreCase("FACE") || tx.isFaceVerified())) {
                faceCount++;
            } else {
                otpCount++;
            }

            // Scheme tracking
            String sType = tx.getSchemeType();
            String sName = tx.getSchemeName();
            if (sType == null || sType.isEmpty()) {
                try {
                    Beneficiary ben = beneficiaryRepository.findByUsername(tx.getBeneficiaryUsername());
                    if (ben != null && ben.getAnnualIncome() > 0) {
                        SchemeType resolved = determineSchemeByIncome(ben.getAnnualIncome());
                        sType = resolved != null ? resolved.name() : "INCOME_BASED";
                        sName = sType + " Quota Scheme";
                    } else {
                        sType = "STANDARD";
                        sName = "Standard TPDS Subsidized Quota";
                    }
                } catch (Exception e) {
                    sType = "STANDARD";
                    sName = "Standard Subsidized Scheme";
                }
            }
            if (sName == null || sName.isEmpty()) {
                sName = sType + " Ration Scheme";
            }
            schemeCountMap.put(sType, schemeCountMap.getOrDefault(sType, 0) + 1);
            schemeNameMap.putIfAbsent(sType, sName);

            // Supplies breakdown
            List<String> names = tx.getSuppliesName();
            List<Float> weights = tx.getSuppliesWeight();
            List<Float> costs = tx.getCostPerSupplies();

            if (names != null && !names.isEmpty()) {
                for (int i = 0; i < names.size(); i++) {
                    String cName = names.get(i);
                    float weight = (weights != null && i < weights.size() && weights.get(i) != null) ? weights.get(i) : 0f;
                    float cost = (costs != null && i < costs.size() && costs.get(i) != null) ? costs.get(i) : 0f;

                    totalQuantity += weight;
                    totalRevenue += cost;

                    Map<String, Object> cData = commodityMap.computeIfAbsent(cName, k -> {
                        Map<String, Object> map = new HashMap<>();
                        map.put("name", k);
                        map.put("totalWeight", 0.0);
                        map.put("totalRevenue", 0.0);
                        map.put("allocationCount", 0);
                        return map;
                    });

                    cData.put("totalWeight", ((Double) cData.get("totalWeight")) + weight);
                    cData.put("totalRevenue", ((Double) cData.get("totalRevenue")) + cost);
                    cData.put("allocationCount", ((Integer) cData.get("allocationCount")) + 1);
                }
            }
        }

        // Format commodities list with avgRate
        List<Map<String, Object>> commodityList = new ArrayList<>();
        for (Map<String, Object> item : commodityMap.values()) {
            double w = (Double) item.get("totalWeight");
            double r = (Double) item.get("totalRevenue");
            double avgRate = w > 0 ? (r / w) : 0.0;
            item.put("avgRate", Math.round(avgRate * 100.0) / 100.0);
            item.put("totalWeight", Math.round(w * 100.0) / 100.0);
            item.put("totalRevenue", Math.round(r * 100.0) / 100.0);
            commodityList.add(item);
        }

        // Format schemes list
        List<Map<String, Object>> schemeList = new ArrayList<>();
        for (Map.Entry<String, Integer> entry : schemeCountMap.entrySet()) {
            Map<String, Object> sMap = new HashMap<>();
            sMap.put("schemeType", entry.getKey());
            sMap.put("schemeName", schemeNameMap.getOrDefault(entry.getKey(), entry.getKey()));
            sMap.put("count", entry.getValue());
            double pct = totalTransactions > 0 ? ((double) entry.getValue() * 100.0 / totalTransactions) : 0.0;
            sMap.put("percentage", Math.round(pct * 10.0) / 10.0);
            schemeList.add(sMap);
        }

        analytics.put("distributorUsername", distributorUsername);
        analytics.put("totalBeneficiariesServed", uniqueBeneficiaries.size());
        analytics.put("totalTransactions", totalTransactions);
        analytics.put("totalRevenue", Math.round(totalRevenue * 100.0) / 100.0);
        analytics.put("totalQuantityDistributed", Math.round(totalQuantity * 100.0) / 100.0);
        analytics.put("commodities", commodityList);
        analytics.put("schemes", schemeList);
        analytics.put("faceVerifications", faceCount);
        analytics.put("otpVerifications", otpCount);

        return analytics;
    }

    // RESULT CLASS
    private static class AllocationResult {
        List<String> suppliesName;
        List<Float> suppliesWeight;
        List<Float> costPerSupplies;
        double totalCost;
    }
}