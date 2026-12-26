package com.rationApplication.RationApplication.service;

import com.rationApplication.RationApplication.dto.AuthResponse;
import com.rationApplication.RationApplication.dto.RegisterRequest;
import com.rationApplication.RationApplication.dto.AadhaarRequest;
import com.rationApplication.RationApplication.entity.Aadhaar;
import com.rationApplication.RationApplication.entity.Beneficiary;
import com.rationApplication.RationApplication.entity.User;
import com.rationApplication.RationApplication.enums.EmploymentStatus;
import com.rationApplication.RationApplication.repository.AadhaarRepository;
import com.rationApplication.RationApplication.repository.BeneficiaryRepository;
import com.rationApplication.RationApplication.repository.UserRepository;
import com.rationApplication.RationApplication.security.JwtTokenProvider;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

@Service
@Slf4j
public class AuthService {

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private BeneficiaryRepository beneficiaryRepository;

    @Autowired
    private JwtTokenProvider jwtTokenProvider;

    @Autowired
    private AadhaarRepository aadhaarRepository;

    private static final PasswordEncoder passwordEncoder = new BCryptPasswordEncoder();

    @Transactional
    public AuthResponse register(RegisterRequest request) {
        try {
            // Validate input
            if (request.getUsername() == null || request.getUsername().isEmpty()) {
                log.warn("Username is required");
                return new AuthResponse("Username is required", false);
            }

            User existingUser = userRepository.findByUsername(request.getUsername());
            Beneficiary existingBeneficiary = beneficiaryRepository.findByUsername(request.getUsername());

            if (existingUser != null || existingBeneficiary != null) {
                log.warn("Username already exists: {}", request.getUsername());
                return new AuthResponse("Username already exists", false);
            }

            // Set default roles if not provided
            List<String> roles = request.getRoles();
            if (roles == null || roles.isEmpty()) {
                roles = List.of("BENEFICIARY");
                log.info("No roles provided, defaulting to BENEFICIARY");
            }

            String rawPassword = request.getPassword();
            if (rawPassword == null || rawPassword.trim().isEmpty()) {
                if (roles.contains("ADMIN")) {
                    rawPassword = "Admin@123";
                } else if (roles.contains("DISTRIBUTOR")) {
                    rawPassword = "Distributor@123";
                } else {
                    rawPassword = "Beneficiary@123";
                }
            }

            User user = new User();
            user.setUsername(request.getUsername());
            user.setFullName(request.getFullName() != null && !request.getFullName().isBlank()
                    ? request.getFullName().trim()
                    : request.getUsername());
            user.setPassword(passwordEncoder.encode(rawPassword));
            user.setEmail(request.getEmail());
            user.setRoles(roles);
            user.setStateDistrictCode(request.getStateDistrictCode());
            user.setComplaints(new ArrayList<>());
            user.setIsActive(true);
            user.setCreatedAt(System.currentTimeMillis());
            user.setUpdatedAt(System.currentTimeMillis());

            log.info("Processing registration for username: {} with roles: {}", request.getUsername(), roles);

            if (roles.contains("BENEFICIARY")) {
                user.setUserType("BENEFICIARY");

                List<Aadhaar> members = new ArrayList<>();

                if (request.getFamilyMembers() != null && !request.getFamilyMembers().isEmpty()) {
                    log.info("Processing {} family members for user: {}", request.getFamilyMembers().size(), request.getUsername());

                    for (int i = 0; i < request.getFamilyMembers().size(); i++) {
                        AadhaarRequest aadhaarRequest = request.getFamilyMembers().get(i);

                        try {
                            // Validate
                            if (aadhaarRequest == null) {
                                log.error("Family member data is null at index {}", i);
                                return new AuthResponse("Family member data is null at index " + i, false);
                            }

                            String aadhaarNumber = aadhaarRequest.getAadhaarNumber();
                            if (aadhaarNumber == null || aadhaarNumber.trim().isEmpty()) {
                                log.error("Aadhaar number is empty for member {}", i);
                                return new AuthResponse("Aadhaar number cannot be empty for member " + i, false);
                            }

                            String name = aadhaarRequest.getName();
                            if (name == null || name.trim().isEmpty()) {
                                log.error("Name is empty for member {}", i);
                                return new AuthResponse("Name cannot be empty for member " + i, false);
                            }

                            String dateOfBirthStr = aadhaarRequest.getDateOfBirth();
                            if (dateOfBirthStr == null || dateOfBirthStr.trim().isEmpty()) {
                                log.error("Date of birth is empty for member {}", i);
                                return new AuthResponse("Date of birth cannot be empty for member " + i, false);
                            }

                            String employmentStatus = aadhaarRequest.getEmploymentStatus();
                            if (employmentStatus == null || employmentStatus.trim().isEmpty()) {
                                log.error("Employment status is empty for member {}", i);
                                return new AuthResponse("Employment status cannot be empty for member " + i, false);
                            }

                            try {
                                EmploymentStatus.valueOf(employmentStatus.toUpperCase());
                            } catch (IllegalArgumentException e) {
                                log.error("Invalid employment status for member {}: {}", i, employmentStatus);
                                return new AuthResponse("Invalid employment status: " + employmentStatus + ". Valid values: GOVERNMENT, PRIVATE, STUDENT, HOUSE_WIFE, UNEMPLOYED", false);
                            }

                            LocalDate dateOfBirth = LocalDate.parse(dateOfBirthStr);

                            Aadhaar aadhaar = new Aadhaar(
                                    aadhaarNumber.trim(),
                                    name.trim(),
                                    dateOfBirth,
                                    employmentStatus.trim()
                            );

                            members.add(aadhaar);
                            log.info("Family member {} prepared: Aadhaar={}, Name={}", i, aadhaarNumber, name);

                        } catch (IllegalArgumentException e) {
                            log.error("Invalid data for member {}: {}", i, e.getMessage());
                            return new AuthResponse("Invalid employment status for member " + i, false);
                        } catch (Exception e) {
                            log.error("Error processing member {}: {}", i, e.getMessage(), e);
                            return new AuthResponse("Invalid family member data at index " + i, false);
                        }
                    }
                }

                Beneficiary beneficiary = new Beneficiary();
                beneficiary.setUsername(request.getUsername());
                beneficiary.setFullName(user.getFullName());
                beneficiary.setPassword(user.getPassword());
                beneficiary.setEmail(request.getEmail());
                beneficiary.setRoles(roles);
                beneficiary.setStateDistrictCode(request.getStateDistrictCode());
                beneficiary.setAnnualIncome(request.getAnnualIncome() != null ? request.getAnnualIncome() : 0);
                beneficiary.setComplaints(new ArrayList<>());
                beneficiary.setTransactions(new ArrayList<>());
                beneficiary.setIsActive(true);
                beneficiary.setCreatedAt(System.currentTimeMillis());
                beneficiary.setUpdatedAt(System.currentTimeMillis());
                beneficiary.setMembers(members);

                userRepository.save(user);
                log.info("User saved: {}", request.getUsername());

                if (!members.isEmpty()) {
                    aadhaarRepository.saveAll(members);
                    log.info("Aadhaar members saved for user: {} (count: {})", request.getUsername(), members.size());
                }

                beneficiaryRepository.save(beneficiary);
                log.info("Beneficiary registered successfully with RC: {}", request.getUsername());

            } else if (roles.contains("DISTRIBUTOR")) {
                user.setUserType("DISTRIBUTOR");
                userRepository.save(user);
                log.info("Distributor registered: {}", request.getUsername());

            } else if (roles.contains("ADMIN")) {
                user.setUserType("ADMIN");
                userRepository.save(user);
                log.info("Admin registered: {}", request.getUsername());

            } else {
                userRepository.save(user);
                log.info("User registered with default role: {}", request.getUsername());
            }

            // Generate tokens with roles
            String token = jwtTokenProvider.generateToken(user.getUsername(), user.getRoles());
            String refreshToken = jwtTokenProvider.generateRefreshToken(user.getUsername());

            log.info("Tokens generated for user: {} with roles: {}", user.getUsername(), user.getRoles());

            AuthResponse authResponse = new AuthResponse(token, refreshToken, user.getUsername(), user.getRoles(),
                    user.getEmail(), user.getStateDistrictCode());
            authResponse.setFullName(user.getFullName());
            return authResponse;

        } catch (Exception e) {
            log.error("Error during registration: {}", e.getMessage(), e);
            return new AuthResponse("Registration failed: " + e.getMessage(), false);
        }
    }

    public AuthResponse login(String username, String password) {
        try {
            log.info("Login attempt for user: {}", username);

            Optional<User> user = Optional.ofNullable(userRepository.findByUsername(username));

            if (user.isEmpty()) {
                log.warn("User not found: {}", username);
                return new AuthResponse("User not found", false);
            }

            User existingUser = user.get();

            if (!existingUser.isUserActive()) {
                log.warn("User account is inactive: {}", username);
                return new AuthResponse("User account is inactive", false);
            }

            if (!passwordEncoder.matches(password, existingUser.getPassword())) {
                log.warn("Invalid password for user: {}", username);
                return new AuthResponse("Invalid credentials", false);
            }

            // Extract roles
            List<String> roles = new ArrayList<>();
            if (existingUser.getRoles() != null && !existingUser.getRoles().isEmpty()) {
                for (String role : existingUser.getRoles()) {
                    if (!role.startsWith("ROLE_")) {
                        roles.add(role);
                    } else {
                        roles.add(role.replace("ROLE_", ""));
                    }
                }
            }

            log.info("User roles extracted from database: {} for user: {}", roles, username);

            // Generate JWT token with roles
            String token = jwtTokenProvider.generateToken(username, roles);
            String refreshToken = jwtTokenProvider.generateRefreshToken(username);

            log.info("Token generated for user: {} with roles: {}", username, roles);

            AuthResponse response = new AuthResponse(
                    token,
                    refreshToken,
                    username,
                    roles,
                    existingUser.getEmail(),
                    existingUser.getStateDistrictCode()
            );
            response.setFullName(existingUser.getFullName());

            log.info("Login successful for user: {} - Response: {}", username, response);

            return response;

        } catch (Exception e) {
            log.error("Error during login for user: {}: {}", username, e.getMessage(), e);
            return new AuthResponse("Login failed: " + e.getMessage(), false);
        }
    }

    public AuthResponse refreshToken(String refreshToken) {
        try {
            log.info("Refreshing token");

            if (refreshToken == null || refreshToken.isEmpty()) {
                log.warn("Refresh token is required");
                return new AuthResponse("Refresh token is required", false);
            }

            if (jwtTokenProvider.validateToken(refreshToken)) {
                String username = jwtTokenProvider.getUsernameFromToken(refreshToken);
                User user = userRepository.findByUsername(username);

                if (user != null && user.isUserActive()) {
                    String newToken = jwtTokenProvider.generateToken(user.getUsername(), user.getRoles());
                    String newRefreshToken = jwtTokenProvider.generateRefreshToken(user.getUsername());

                    log.info("Token refreshed successfully for user: {}", username);

                    AuthResponse refreshed = new AuthResponse(newToken, newRefreshToken, user.getUsername(), user.getRoles(),
                            user.getEmail(), user.getStateDistrictCode());
                    refreshed.setFullName(user.getFullName());
                    return refreshed;
                } else {
                    log.warn("User not found or inactive for token refresh: {}", username);
                    return new AuthResponse("User not found or account is inactive", false);
                }
            } else {
                log.warn("Invalid refresh token");
                return new AuthResponse("Invalid refresh token", false);
            }
        } catch (Exception e) {
            log.error("Error refreshing token: {}", e.getMessage(), e);
            return new AuthResponse("Token refresh failed: " + e.getMessage(), false);
        }
    }

    public boolean validateToken(String token) {
        try {
            if (token == null || token.isEmpty()) {
                log.warn("Token is null or empty");
                return false;
            }

            boolean isValid = jwtTokenProvider.validateToken(token);
            log.debug("Token validation result: {}", isValid);
            return isValid;
        } catch (Exception e) {
            log.error("Error validating token: {}", e.getMessage());
            return false;
        }
    }

    public String getUsernameFromToken(String token) {
        try {
            if (token == null || token.isEmpty()) {
                log.warn("Token is null or empty");
                return null;
            }

            String username = jwtTokenProvider.getUsernameFromToken(token);
            log.debug("Username extracted from token: {}", username);
            return username;
        } catch (Exception e) {
            log.error("Error getting username from token: {}", e.getMessage());
            return null;
        }
    }

    public User getUserByUsername(String username) {
        try {
            log.debug("Fetching user by username: {}", username);
            return userRepository.findByUsername(username);
        } catch (Exception e) {
            log.error("Error fetching user by username: {}", e.getMessage());
            return null;
        }
    }

    public boolean usernameExists(String username) {
        try {
            boolean exists = userRepository.findByUsername(username) != null;
            log.debug("Username existence check for {}: {}", username, exists);
            return exists;
        } catch (Exception e) {
            log.error("Error checking username existence: {}", e.getMessage());
            return false;
        }
    }

    public boolean emailExists(String email) {
        try {
            List<User> allUsers = userRepository.findAll();
            for (User user : allUsers) {
                if (user.getEmail() != null && user.getEmail().equals(email)) {
                    log.debug("Email found: {}", email);
                    return true;
                }
            }
            log.debug("Email not found: {}", email);
            return false;
        } catch (Exception e) {
            log.error("Error checking email existence: {}", e.getMessage());
            return false;
        }
    }

    public void deactivateUser(String username) {
        try {
            User user = userRepository.findByUsername(username);
            if (user != null) {
                user.setIsActive(false);
                user.setUpdatedAt(System.currentTimeMillis());
                userRepository.save(user);
                log.info("User deactivated: {}", username);
            } else {
                log.warn("User not found for deactivation: {}", username);
            }
        } catch (Exception e) {
            log.error("Error deactivating user: {}", e.getMessage());
        }
    }

    public void activateUser(String username) {
        try {
            User user = userRepository.findByUsername(username);
            if (user != null) {
                user.setIsActive(true);
                user.setUpdatedAt(System.currentTimeMillis());
                userRepository.save(user);
                log.info("User activated: {}", username);
            } else {
                log.warn("User not found for activation: {}", username);
            }
        } catch (Exception e) {
            log.error("Error activating user: {}", e.getMessage());
        }
    }

    public boolean resetPassword(String username, String newPassword) {
        try {
            User user = userRepository.findByUsername(username);
            if (user != null) {
                user.setPassword(passwordEncoder.encode(newPassword));
                user.setUpdatedAt(System.currentTimeMillis());
                userRepository.save(user);
                
                // If it's a beneficiary, we also need to update the Beneficiary collection
                if ("BENEFICIARY".equals(user.getUserType()) || user.getRoles().contains("BENEFICIARY")) {
                    Beneficiary beneficiary = beneficiaryRepository.findByUsername(username);
                    if (beneficiary != null) {
                        beneficiary.setPassword(user.getPassword());
                        beneficiary.setUpdatedAt(System.currentTimeMillis());
                        beneficiaryRepository.save(beneficiary);
                    }
                }
                
                log.info("Password reset successfully for user: {}", username);
                return true;
            }
            log.warn("User not found for password reset: {}", username);
            return false;
        } catch (Exception e) {
            log.error("Error resetting password for user {}: {}", username, e.getMessage());
            return false;
        }
    }
}