package no.strazdins.rebus;

import static org.hamcrest.Matchers.containsString;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

/**
 * Tests for the web infrastructure: OpenAPI documentation, Swagger UI and CORS.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK)
@AutoConfigureMockMvc
@ActiveProfiles("test")
class WebInfrastructureTests {
  // One of the origins listed in application-test.properties
  private static final String ALLOWED_ORIGIN = "http://localhost:8000";

  @Autowired
  MockMvc mvc;

  @Test
  void openApiDocsArePublic() throws Exception {
    mvc.perform(get("/openapi-docs"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.openapi").exists())
        .andExpect(jsonPath("$.paths['/authenticate']").exists())
        .andExpect(jsonPath("$.paths['/challenges']").exists());
  }

  @Test
  void swaggerUiIsPublic() throws Exception {
    // The configured Swagger UI path redirects to the actual UI page
    String redirectUrl = mvc.perform(get("/swagger-ui/index.html"))
        .andExpect(status().is3xxRedirection())
        .andReturn().getResponse().getRedirectedUrl();
    assertNotNull(redirectUrl);
    mvc.perform(get(redirectUrl))
        .andExpect(status().isOk())
        .andExpect(content().string(containsString("swagger")));
  }

  @Test
  void corsPreflightFromAllowedOriginSucceeds() throws Exception {
    mvc.perform(options("/challenges")
            .header("Origin", ALLOWED_ORIGIN)
            .header("Access-Control-Request-Method", "GET"))
        .andExpect(status().isOk())
        .andExpect(header().string("Access-Control-Allow-Origin", ALLOWED_ORIGIN))
        .andExpect(header().string("Access-Control-Allow-Credentials", "true"));
  }

  @Test
  void corsPreflightFromOtherOriginIsRejected() throws Exception {
    mvc.perform(options("/challenges")
            .header("Origin", "http://evil.example.com")
            .header("Access-Control-Request-Method", "GET"))
        .andExpect(status().isForbidden())
        .andExpect(header().doesNotExist("Access-Control-Allow-Origin"));
  }

  @Test
  void publicEndpointReturnsJson() throws Exception {
    mvc.perform(get("/challenges").header("Origin", ALLOWED_ORIGIN))
        .andExpect(status().isOk())
        .andExpect(header().string("Access-Control-Allow-Origin", ALLOWED_ORIGIN))
        .andExpect(jsonPath("$.status").value("SUCCESS"))
        .andExpect(jsonPath("$.data").isArray());
  }
}
