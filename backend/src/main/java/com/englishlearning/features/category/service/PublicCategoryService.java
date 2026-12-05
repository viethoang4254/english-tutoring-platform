package com.englishlearning.features.category.service;
import com.englishlearning.features.category.repository.CategoryRepository;
import com.englishlearning.common.api.ApiId;
import java.util.List;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
@Service
@Transactional(readOnly=true)
public class PublicCategoryService {
 private final CategoryRepository categories;
 public PublicCategoryService(CategoryRepository categories){this.categories=categories;}
 public record Item(ApiId id,String name){}
 public record Page(List<Item> items,int page,int size,boolean hasNext){}
 public Page list(int page,int size){
  if(page<0||size<1||size>100||(long)page*size>Integer.MAX_VALUE)throw new CategoryFailure(CategoryFailure.Reason.INVALID);
  var rows=categories.list(page,size,true);
  return new Page(rows.stream().limit(size).map(c->new Item(c.id(),c.name())).toList(),page,size,rows.size()>size);
 }
}
