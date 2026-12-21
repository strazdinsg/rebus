package no.strazdins.rebus;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.Optional;
import no.strazdins.rebus.model.User;
import no.strazdins.rebus.repositories.AnswerRepository;
import no.strazdins.rebus.repositories.ChallengeRepository;
import no.strazdins.rebus.repositories.UserRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;

/**
 * Verify that the application starts with the e2etest profile and that the test data
 * (used by the Playwright end-to-end tests) is created on startup.
 */
@SpringBootTest(properties = {
    // Separate in-memory database, so that data from other tests does not interfere
    "spring.datasource.url=jdbc:h2:mem:e2estartuptestdb",
    "admin_name=E2E Admin",
    "admin_pin=9001",
    "user_name=E2E User",
    "user_pin=9002"
})
@ActiveProfiles({"test", "e2etest"})
class E2eTestDataInitializerTests {
  @Autowired
  private UserRepository userRepository;
  @Autowired
  private ChallengeRepository challengeRepository;
  @Autowired
  private AnswerRepository answerRepository;

  @Test
  void testUsersAreCreated() {
    assertEquals(3, userRepository.count());

    Optional<User> admin = userRepository.findFirstByIsAdminTrue();
    assertTrue(admin.isPresent());
    assertEquals("E2E Admin", admin.get().getName());
    assertEquals("9001", admin.get().getPin());
    assertTrue(admin.get().getAuthorities().contains("ROLE_ADMIN"));

    Optional<User> user = userRepository.findByName("E2E User");
    assertTrue(user.isPresent());
    assertFalse(user.get().isAdmin());
    assertEquals("9002", user.get().getPin());

    long regularUserCount = 0;
    for (User u : userRepository.findAllByIsAdminFalse()) {
      assertFalse(u.isAdmin());
      regularUserCount++;
    }
    assertEquals(2, regularUserCount);
  }

  @Test
  void testChallengesAndAnswersAreCreated() {
    assertEquals(3, challengeRepository.count());
    // 3 challenges x 2 regular users
    assertEquals(6, answerRepository.count());
  }
}
