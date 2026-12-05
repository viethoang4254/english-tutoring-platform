package com.englishlearning.features.category.controller;
import com.englishlearning.features.category.service.PublicCategoryService;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.util.Set;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
@RestController
@RequestMapping("/api/v1/public/categories")
public class PublicCategoryController {
 private final PublicCategoryService service;
 public PublicCategoryController(PublicCategoryService service){this.service=service;}
 @GetMapping public ResponseEntity<PublicCategoryService.Page> list(HttpServletRequest r)throws IOException{
  if(!Set.of("page","size").containsAll(r.getParameterMap().keySet())||r.getInputStream().read()!=-1)throw CategoryController.invalid();
  return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(service.list(CategoryController.number(r,"page",0),CategoryController.number(r,"size",20)));
 }
}
